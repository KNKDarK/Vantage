import type { SiteCategory, SiteRole, WorkspaceSite } from "./types";

export type CatalogSite = Omit<WorkspaceSite, "custom"> & { popular?: boolean };

export const CATEGORIES: { id: SiteCategory; label: string; hint: string }[] = [
  { id: "ai-training", label: "AI training", hint: "Data labeling & RLHF platforms" },
  { id: "freelancing", label: "Freelancing", hint: "Client marketplaces" },
  { id: "jobs", label: "Jobs & internships", hint: "Applications pipeline" },
  { id: "bug-bounty", label: "Bug bounty", hint: "Programs & security labs" },
  { id: "learning", label: "Learning", hint: "Courses & practice" },
  { id: "dev", label: "Dev & AI tools", hint: "Code, models, docs" },
  { id: "general", label: "Most visited", hint: "Top sites on the internet" },
];

const s = (
  id: string,
  name: string,
  url: string,
  category: SiteCategory,
  role: SiteRole,
  board = false,
  popular = false
): CatalogSite => ({ id, name, url, category, role, board, popular, targetRateMinor: 0 });

export const CATALOG: CatalogSite[] = [
  s("outlier", "Outlier", "https://outlier.ai", "ai-training", "work", true, true),
  s("dataannotation", "DataAnnotation", "https://www.dataannotation.tech", "ai-training", "work", true, true),
  s("mindrift", "Mindrift", "https://mindrift.ai", "ai-training", "work", true),
  s("handshake", "Handshake AI", "https://joinhandshake.com", "ai-training", "work", true, true),
  s("alignerr", "Alignerr", "https://www.alignerr.com", "ai-training", "work", true),
  s("mercor", "Mercor", "https://mercor.com", "ai-training", "work", true, true),
  s("prolific", "Prolific", "https://www.prolific.com", "ai-training", "work", true),
  s("appen", "Appen", "https://www.appen.com", "ai-training", "work", true),

  s("upwork", "Upwork", "https://www.upwork.com", "freelancing", "work", true, true),
  s("fiverr", "Fiverr", "https://www.fiverr.com", "freelancing", "work", true, true),
  s("freelancer", "Freelancer", "https://www.freelancer.com", "freelancing", "work", true),
  s("toptal", "Toptal", "https://www.toptal.com", "freelancing", "work", true),
  s("contra", "Contra", "https://contra.com", "freelancing", "work", true),

  s("linkedin", "LinkedIn", "https://www.linkedin.com", "jobs", "work", false, true),
  s("naukri", "Naukri", "https://www.naukri.com", "jobs", "work", false, true),
  s("indeed", "Indeed", "https://www.indeed.com", "jobs", "work", false, true),
  s("wellfound", "Wellfound", "https://wellfound.com", "jobs", "work"),
  s("internshala", "Internshala", "https://internshala.com", "jobs", "work"),
  s("glassdoor", "Glassdoor", "https://www.glassdoor.com", "jobs", "work"),

  s("hackerone", "HackerOne", "https://hackerone.com", "bug-bounty", "work", true, true),
  s("bugcrowd", "Bugcrowd", "https://www.bugcrowd.com", "bug-bounty", "work", true),
  s("intigriti", "Intigriti", "https://www.intigriti.com", "bug-bounty", "work", true),
  s("portswigger", "PortSwigger Academy", "https://portswigger.net/web-security", "bug-bounty", "learn", false, true),
  s("tryhackme", "TryHackMe", "https://tryhackme.com", "bug-bounty", "learn"),
  s("hackthebox", "Hack The Box", "https://www.hackthebox.com", "bug-bounty", "learn"),

  s("leetcode", "LeetCode", "https://leetcode.com", "learning", "learn", false, true),
  s("coursera", "Coursera", "https://www.coursera.org", "learning", "learn", false, true),
  s("udemy", "Udemy", "https://www.udemy.com", "learning", "learn"),
  s("freecodecamp", "freeCodeCamp", "https://www.freecodecamp.org", "learning", "learn"),
  s("kaggle", "Kaggle", "https://www.kaggle.com", "learning", "learn"),

  s("github", "GitHub", "https://github.com", "dev", "work", false, true),
  s("stackoverflow", "Stack Overflow", "https://stackoverflow.com", "dev", "learn", false, true),
  s("huggingface", "Hugging Face", "https://huggingface.co", "dev", "learn"),
  s("chatgpt", "ChatGPT", "https://chatgpt.com", "dev", "work", false, true),
  s("claude", "Claude", "https://claude.ai", "dev", "work", false, true),

  s("google", "Google", "https://www.google.com", "general", "work", false, true),
  s("youtube", "YouTube", "https://www.youtube.com", "general", "distraction", false, true),
  s("instagram", "Instagram", "https://www.instagram.com", "general", "distraction", false, true),
  s("x", "X (Twitter)", "https://x.com", "general", "distraction", false, true),
  s("reddit", "Reddit", "https://www.reddit.com", "general", "distraction", false, true),
  s("facebook", "Facebook", "https://www.facebook.com", "general", "distraction", false, true),
  s("whatsapp", "WhatsApp Web", "https://web.whatsapp.com", "general", "distraction", false, true),
  s("netflix", "Netflix", "https://www.netflix.com", "general", "distraction", false, true),
  s("wikipedia", "Wikipedia", "https://www.wikipedia.org", "general", "learn", false, true),
];

export function normalizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(withScheme);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) return null;
    return `${u.protocol}//${u.hostname}${u.pathname === "/" ? "" : u.pathname}`;
  } catch {
    return null;
  }
}

export function siteIdFromUrl(url: string): string {
  const host = new URL(url).hostname.replace(/^www\./, "");
  return host.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 40);
}

export function siteNameFromUrl(url: string): string {
  const base = new URL(url).hostname.replace(/^www\./, "").split(".")[0] ?? url;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

export function initials(name: string): string {
  return name.replace(/[^A-Za-z0-9 ]/g, "").split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
}

export function toWorkspaceSite(c: CatalogSite, role: SiteRole = c.role): WorkspaceSite {
  return { id: c.id, name: c.name, url: c.url, category: c.category, role, board: c.board, custom: false, targetRateMinor: 0 };
}
