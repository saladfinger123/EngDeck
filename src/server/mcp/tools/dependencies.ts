import "server-only";
import { z } from "zod";
import {
  addDependency,
  dependencyInput,
  listDependencies,
  listSubtasks,
  removeDependency,
} from "../../services/task-relations";
import { defineTool, ref } from "../define";
import { compactTask } from "../resolve";

export const dependencyTools = [
  defineTool({
    name: "list_subtasks",
    title: "List subtasks",
    description: "Lists direct child tasks of a parent task.",
    input: { task: ref.describe("Parent task key or id") },
    readOnly: true,
    run: async (actor, a) => (await listSubtasks(actor, a.task)).map(compactTask),
  }),

  defineTool({
    name: "list_dependencies",
    title: "List task dependencies",
    description: "Returns blockedBy, blocks and related tasks for a task.",
    input: { task: ref.describe("Task key or id") },
    readOnly: true,
    run: async (actor, a) => {
      const deps = await listDependencies(actor, a.task);
      return {
        blockedBy: deps.blockedBy.map(compactTask),
        blocks: deps.blocks.map(compactTask),
        related: deps.related.map(compactTask),
      };
    },
  }),

  defineTool({
    name: "add_dependency",
    title: "Add task dependency",
    description:
      "Links two tasks. relation=blocked_by means this task waits on the other; blocks means this task blocks the other; relates is a soft link. Cycles are rejected.",
    input: {
      task: ref.describe("Source task key or id"),
      other: ref.describe("Other task key or id"),
      relation: z.enum(["blocked_by", "blocks", "relates"]),
    },
    run: async (actor, a) => {
      const deps = await addDependency(actor, a.task, dependencyInput.parse({ task: a.other, relation: a.relation }));
      return {
        blockedBy: deps.blockedBy.map(compactTask),
        blocks: deps.blocks.map(compactTask),
        related: deps.related.map(compactTask),
      };
    },
  }),

  defineTool({
    name: "remove_dependency",
    title: "Remove task dependency",
    description: "Removes any dependency or relation edge between two tasks.",
    input: { task: ref, other: ref.describe("Other task key or id") },
    destructive: true,
    run: async (actor, a) => {
      const deps = await removeDependency(actor, a.task, a.other);
      return {
        blockedBy: deps.blockedBy.map(compactTask),
        blocks: deps.blocks.map(compactTask),
        related: deps.related.map(compactTask),
      };
    },
  }),
];
