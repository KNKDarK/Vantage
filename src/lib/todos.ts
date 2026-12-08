export type Priority = "low" | "med" | "high";
export type Todo = {
  id: string;
  text: string;
  done: boolean;
  priority: Priority;
  createdAt: number;
};

export const TODO_STORAGE_KEY = "vantage.todos";

export function loadTodos(raw: string | null): Todo[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as Todo[]) : [];
  } catch {
    return [];
  }
}

export function saveTodos(todos: Todo[]): string {
  return JSON.stringify(todos);
}

export function addTodo(
  todos: Todo[],
  text: string,
  priority: Priority,
  id: string,
  now: number
): Todo[] {
  const trimmed = text.trim();
  if (!trimmed) return todos;
  return [{ id, text: trimmed, done: false, priority, createdAt: now }, ...todos];
}

export function toggleTodo(todos: Todo[], id: string): Todo[] {
  return todos.map((t) => (t.id === id ? { ...t, done: !t.done } : t));
}

export function removeTodo(todos: Todo[], id: string): Todo[] {
  return todos.filter((t) => t.id !== id);
}

export function filterTodos(todos: Todo[], filter: "all" | "active" | "done"): Todo[] {
  if (filter === "all") return todos;
  if (filter === "active") return todos.filter((t) => !t.done);
  return todos.filter((t) => t.done);
}

export function remainingCount(todos: Todo[]): number {
  return todos.filter((t) => !t.done).length;
}
