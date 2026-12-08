import { test } from "node:test";
import assert from "node:assert/strict";
import {
  loadTodos,
  saveTodos,
  addTodo,
  toggleTodo,
  removeTodo,
  filterTodos,
  remainingCount,
} from "../src/lib/todos.ts";

test("loadTodos returns [] for missing/invalid data", () => {
  assert.deepEqual(loadTodos(null), []);
  assert.deepEqual(loadTodos(""), []);
  assert.deepEqual(loadTodos("{bad"), []);
  assert.deepEqual(loadTodos("42"), []);
});

test("loadTodos parses valid arrays", () => {
  const raw = JSON.stringify([{ id: "1", text: "a", done: false, priority: "med", createdAt: 1 }]);
  assert.equal(loadTodos(raw).length, 1);
});

test("saveTodos round-trips", () => {
  const todos = [{ id: "1", text: "a", done: false, priority: "med", createdAt: 1 }];
  assert.deepEqual(loadTodos(saveTodos(todos)), todos);
});

test("addTodo prepends a trimmed todo and ignores empty", () => {
  const t = addTodo([], "  hello  ", "high", "id1", 100);
  assert.equal(t.length, 1);
  assert.equal(t[0].text, "hello");
  assert.equal(t[0].done, false);
  assert.equal(t[0].priority, "high");
  assert.equal(addTodo([], "   ", "med", "id2", 1).length, 0);
});

test("toggleTodo flips done", () => {
  const t = addTodo([], "x", "low", "id1", 1);
  const toggled = toggleTodo(t, "id1");
  assert.equal(toggled[0].done, true);
  assert.equal(toggleTodo(toggled, "id1")[0].done, false);
});

test("removeTodo removes by id", () => {
  const t = addTodo(addTodo([], "a", "med", "1", 1), "b", "med", "2", 2);
  assert.equal(removeTodo(t, "1").length, 1);
  assert.equal(removeTodo(t, "1")[0].id, "2");
});

test("filterTodos filters correctly", () => {
  const t = toggleTodo(addTodo(addTodo([], "a", "med", "1", 1), "b", "med", "2", 2), "1");
  assert.equal(filterTodos(t, "all").length, 2);
  assert.equal(filterTodos(t, "active").length, 1);
  assert.equal(filterTodos(t, "done").length, 1);
});

test("remainingCount counts unfinished", () => {
  const t = toggleTodo(addTodo(addTodo([], "a", "med", "1", 1), "b", "med", "2", 2), "1");
  assert.equal(remainingCount(t), 1);
});
