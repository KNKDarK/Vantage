import { useState } from "react";
import { api, errorText } from "../lib/api";
import type { Dashboard } from "../lib/types";
import {
  activeBillTotals,
  goalProgress,
  netSurplus,
  streakLabel,
  type GoalCurrency,
} from "../lib/goals";
import { formatMinorDecimal, formatMinorUnits, parseMinorUnits } from "../lib/money";
import { Panel } from "./ui";

type Props = {
  data: Dashboard;
  onSaved: (dashboard: Dashboard) => void;
  notify: (message: string, tone: "ok" | "err") => void;
  privacyMode: boolean;
};

function moneyText(amount: number, currency: GoalCurrency): string {
  const minor = Number.isFinite(amount) ? Math.round(amount * 100) : 0;
  return formatMinorUnits(minor, currency);
}

function inputAmount(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "";
  return formatMinorDecimal(Math.round(amount * 100));
}

export default function GoalsPanel({ data, onSaved, notify, privacyMode }: Props) {
  const goal = data.monthlyGoal;
  const progress = goalProgress(goal.target, goal.earned);
  const totals = activeBillTotals(data.recurringBills);
  const goalBillTotal = totals[goal.currency];
  const surplus = netSurplus(goal.earned, goalBillTotal);
  const otherCurrency: GoalCurrency = goal.currency === "USD" ? "INR" : "USD";
  const otherBillTotal = totals[otherCurrency];
  const activeBillCount = data.recurringBills.filter((bill) => bill.active).length;

  const [editing, setEditing] = useState(false);
  const [targetDraft, setTargetDraft] = useState("");
  const [currencyDraft, setCurrencyDraft] = useState<GoalCurrency>(goal.currency);
  const [savingGoal, setSavingGoal] = useState(false);

  const [billName, setBillName] = useState("");
  const [billAmount, setBillAmount] = useState("");
  const [billCurrency, setBillCurrency] = useState<GoalCurrency>(goal.currency);
  const [billDueDay, setBillDueDay] = useState("");
  const [savingBill, setSavingBill] = useState(false);
  const [busyBillId, setBusyBillId] = useState<number | null>(null);

  const mask = privacyMode ? "privacy-mask" : "";

  function toggleEditor() {
    if (editing) {
      setEditing(false);
      return;
    }
    setTargetDraft(inputAmount(goal.target));
    setCurrencyDraft(goal.currency);
    setBillCurrency(goal.currency);
    setEditing(true);
  }

  async function saveGoal() {
    const raw = targetDraft.trim() === "" ? "0" : targetDraft.trim();
    if (parseMinorUnits(raw) === null) {
      notify("Enter a valid goal amount (up to 2 decimals).", "err");
      return;
    }
    setSavingGoal(true);
    try {
      const dashboard = await api.setMonthlyGoal(goal.month, raw, currencyDraft);
      onSaved(dashboard);
      notify(`MONTHLY GOAL FOR ${goal.month} SAVED`, "ok");
      setEditing(false);
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setSavingGoal(false);
    }
  }

  async function addBill() {
    const name = billName.trim();
    if (!name) {
      notify("Bill name is required.", "err");
      return;
    }
    const amount = billAmount.trim();
    const minor = parseMinorUnits(amount);
    if (minor === null || minor <= 0) {
      notify("Enter a bill amount greater than zero (up to 2 decimals).", "err");
      return;
    }
    let dueDay: number | null = null;
    if (billDueDay.trim() !== "") {
      if (!/^[0-9]{1,2}$/.test(billDueDay.trim())) {
        notify("Due day must be a number from 1 to 31.", "err");
        return;
      }
      dueDay = Number(billDueDay.trim());
      if (dueDay < 1 || dueDay > 31) {
        notify("Due day must be between 1 and 31.", "err");
        return;
      }
    }
    setSavingBill(true);
    try {
      const dashboard = await api.addRecurringBill(name, amount, billCurrency, dueDay);
      onSaved(dashboard);
      notify(`RECURRING BILL ADDED: ${name.toUpperCase()}`, "ok");
      setBillName("");
      setBillAmount("");
      setBillDueDay("");
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setSavingBill(false);
    }
  }

  async function runBill(id: number, action: "toggle" | "delete") {
    setBusyBillId(id);
    try {
      const dashboard =
        action === "toggle"
          ? await api.toggleRecurringBill(id)
          : await api.deleteRecurringBill(id);
      onSaved(dashboard);
      notify(action === "toggle" ? "BILL STATUS UPDATED" : "BILL DELETED", "ok");
    } catch (err) {
      notify(errorText(err), "err");
    } finally {
      setBusyBillId(null);
    }
  }

  return (
    <Panel className="hud-cut-sm space-y-3 p-4 sm:p-5">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="font-display text-base font-bold uppercase tracking-wider text-white sm:text-lg">
            MONTHLY GOAL
          </h2>
          <span className="border border-cyan-400/35 bg-cyan-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-200">
            {goal.month} {"//"} {goal.currency}
          </span>
          <span
            className={`border px-2 py-0.5 font-mono text-[10px] font-bold ${
              goal.goalStreak > 0
                ? "border-emerald-400/45 bg-emerald-500/15 text-emerald-300"
                : "border-white/12 bg-white/[0.04] text-slate-400"
            }`}
          >
            {goal.goalStreak > 0 ? `🔥 ` : ""}
            {streakLabel(goal.goalStreak).toUpperCase()}
          </span>
        </div>
        <button
          type="button"
          onClick={toggleEditor}
          className="btn btn-accent self-start sm:self-auto"
        >
          {editing ? "CLOSE EDITOR" : "EDIT GOAL & BILLS"}
        </button>
      </div>

      <div className="space-y-2">
        <div
          role="progressbar"
          aria-label={`Monthly earnings goal progress for ${goal.month}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress.clampedPercent)}
          aria-valuetext={`${progress.percentage.toFixed(1)}% complete`}
          className="relative h-3 w-full overflow-hidden border border-white/10 bg-black/90 p-0.5"
        >
          <div
            className={`h-full transition-[width] duration-500 ease-out ${
              progress.complete
                ? "bg-gradient-to-r from-emerald-500 via-emerald-400 to-emerald-300"
                : "bg-gradient-to-r from-cyan-500 via-cyan-400 to-violet-500"
            }`}
            style={{
              width: `${progress.clampedPercent}%`,
              boxShadow: progress.complete ? "0 0 12px #00ff9d" : "0 0 12px #00f0ff",
            }}
          />
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="border border-white/10 bg-black/50 px-2.5 py-1.5">
            <p className="font-mono text-[9px] font-bold uppercase tracking-widest text-slate-500">
              EARNED / TARGET
            </p>
            <p className={`num font-mono text-xs font-bold text-slate-100 ${mask}`}>
              {moneyText(goal.earned, goal.currency)}{" "}
              <span className="text-slate-500">/</span> {moneyText(goal.target, goal.currency)}
            </p>
          </div>
          <div className="border border-white/10 bg-black/50 px-2.5 py-1.5">
            <p className="font-mono text-[9px] font-bold uppercase tracking-widest text-slate-500">
              COMPLETE
            </p>
            <p className="num font-mono text-xs font-bold text-cyan-200">
              {progress.percentage.toFixed(1)}%
            </p>
          </div>
          <div className="border border-white/10 bg-black/50 px-2.5 py-1.5">
            <p className="font-mono text-[9px] font-bold uppercase tracking-widest text-slate-500">
              REMAINING
            </p>
            {goal.target > 0 ? (
              progress.complete ? (
                <p className="font-mono text-xs font-bold text-emerald-300">TARGET HIT</p>
              ) : (
                <p className={`num font-mono text-xs font-bold text-amber-200 ${mask}`}>
                  {moneyText(progress.remaining, goal.currency)}
                </p>
              )
            ) : (
              <p className="font-mono text-xs font-bold text-slate-500">NO TARGET SET</p>
            )}
          </div>
          <div className="border border-white/10 bg-black/50 px-2.5 py-1.5">
            <p className="font-mono text-[9px] font-bold uppercase tracking-widest text-slate-500">
              STREAK
            </p>
            <p
              className={`font-mono text-xs font-bold ${
                goal.goalStreak > 0 ? "text-emerald-300" : "text-slate-400"
              }`}
            >
              {goal.goalStreak > 0 ? `${goal.goalStreak} MO` : "—"}
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/10 pt-2 font-mono text-[11px] text-slate-400">
        <span>
          ACTIVE BILLS ({goal.currency}){" "}
          <span className={`num font-bold text-slate-200 ${mask}`}>
            {moneyText(goalBillTotal, goal.currency)}
          </span>
        </span>
        <span className={surplus < 0 ? "text-rose-300" : "text-emerald-300"}>
          NET SURPLUS{" "}
          <span className={`num font-bold ${mask}`}>
            {moneyText(surplus, goal.currency)}
          </span>
        </span>
        {otherBillTotal > 0 ? (
          <span>
            OTHER ACTIVE BILLS ({otherCurrency}){" "}
            <span className={`num font-bold text-slate-300 ${mask}`}>
              {moneyText(otherBillTotal, otherCurrency)}
            </span>
          </span>
        ) : null}
        <span className="text-slate-500">
          {data.recurringBills.length > 0
            ? `${activeBillCount} active / ${data.recurringBills.length} tracked`
            : "no bills tracked"}
        </span>
      </div>

      {editing ? (
        <div className="space-y-4 border-t border-white/10 pt-3">
          <div className="space-y-2">
            <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-cyan-300">
              SET MONTHLY TARGET {"//"} {goal.month}
            </p>
            <div className="grid grid-cols-[minmax(0,1fr)_5rem_auto] gap-2">
              <input
                value={targetDraft}
                onChange={(e) => setTargetDraft(e.target.value)}
                placeholder="Target amount (0 clears)"
                inputMode="decimal"
                aria-label="Monthly goal target"
                className={`field num ${mask}`}
              />
              <select
                value={currencyDraft}
                onChange={(e) => setCurrencyDraft(e.target.value as GoalCurrency)}
                aria-label="Monthly goal currency"
                className="field"
              >
                <option value="USD">USD</option>
                <option value="INR">INR</option>
              </select>
              <button
                type="button"
                onClick={() => void saveGoal()}
                disabled={savingGoal}
                className="btn btn-accent disabled:cursor-default"
              >
                {savingGoal ? "SAVING…" : "SAVE GOAL"}
              </button>
            </div>
            <p className="font-mono text-[10px] text-slate-500">
              Earned is computed from settled payouts in the selected currency for {goal.month}.
            </p>
          </div>

          <div className="space-y-2">
            <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-cyan-300">
              RECURRING BILLS
            </p>
            {data.recurringBills.length === 0 ? (
              <p className="border border-dashed border-white/15 bg-black/40 px-2.5 py-2 font-mono text-[11px] text-slate-500">
                No recurring bills yet. Add fixed monthly costs to see net surplus.
              </p>
            ) : (
              <div className="space-y-1.5">
                {data.recurringBills.map((bill) => (
                  <div
                    key={bill.id}
                    className="flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-black/60 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <span
                        className={`font-mono text-xs font-bold ${
                          bill.active ? "text-slate-200" : "text-slate-500 line-through"
                        }`}
                      >
                        {bill.name}
                      </span>
                      <span className="ml-2 font-mono text-[10px] text-slate-500">
                        {bill.dueDay !== null ? `due day ${bill.dueDay}` : "no due day"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`num font-mono text-xs font-bold ${
                          bill.active ? "text-slate-200" : "text-slate-500"
                        } ${mask}`}
                      >
                        {moneyText(bill.amount, bill.currency)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void runBill(bill.id, "toggle")}
                        disabled={busyBillId === bill.id}
                        className="btn btn-step"
                      >
                        {bill.active ? "PAUSE" : "RESUME"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void runBill(bill.id, "delete")}
                        disabled={busyBillId === bill.id}
                        className="btn btn-step text-rose-300"
                      >
                        DEL
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_4.5rem_4.5rem_auto]">
              <input
                value={billName}
                onChange={(e) => setBillName(e.target.value)}
                placeholder="Bill name"
                aria-label="Recurring bill name"
                className="field"
              />
              <input
                value={billAmount}
                onChange={(e) => setBillAmount(e.target.value)}
                placeholder="Amount"
                inputMode="decimal"
                aria-label="Recurring bill amount"
                className={`field num ${mask}`}
              />
              <select
                value={billCurrency}
                onChange={(e) => setBillCurrency(e.target.value as GoalCurrency)}
                aria-label="Recurring bill currency"
                className="field"
              >
                <option value="USD">USD</option>
                <option value="INR">INR</option>
              </select>
              <input
                value={billDueDay}
                onChange={(e) => setBillDueDay(e.target.value)}
                placeholder="Day 1-31"
                inputMode="numeric"
                aria-label="Recurring bill due day"
                className="field num"
              />
              <button
                type="button"
                onClick={() => void addBill()}
                disabled={savingBill}
                className="btn btn-accent col-span-2 disabled:cursor-default sm:col-span-1"
              >
                {savingBill ? "ADDING…" : "ADD BILL"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </Panel>
  );
}
