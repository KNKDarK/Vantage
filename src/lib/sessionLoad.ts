export type ClientLoadMode = "startup" | "restore";

export type ClientLoadPlan = {
  migrateLocalStorage: boolean;
  registerVisit: boolean;
};

// A restore reload reads SQLite as-is. It must not merge the old localStorage
// snapshot or register a new visit on the restored database.
export function clientLoadPlan(mode: ClientLoadMode): ClientLoadPlan {
  return {
    migrateLocalStorage: mode === "startup",
    registerVisit: mode === "startup",
  };
}
