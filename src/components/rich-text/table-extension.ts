"use client";

import { Node, mergeAttributes, type Editor } from "@tiptap/react";
import {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
  deleteColumn,
  deleteRow,
  deleteTable,
  goToNextCell,
  tableEditing,
} from "@tiptap/pm/tables";
import type { Command } from "@tiptap/pm/state";

export const Table = Node.create({
  name: "table",
  group: "block",
  content: "tableRow+",
  isolating: true,

  extendNodeSchema(extension) {
    const roles: Record<string, string> = {
      table: "table",
      tableRow: "row",
      tableHeader: "header_cell",
      tableCell: "cell",
    };
    return roles[extension.name] ? { tableRole: roles[extension.name] } : {};
  },

  parseHTML() {
    return [{ tag: "table" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", { class: "rich-text-table-wrap" }, ["table", mergeAttributes(HTMLAttributes), ["tbody", 0]]];
  },

  addProseMirrorPlugins() {
    return [tableEditing()];
  },

  addKeyboardShortcuts() {
    return {
      Tab: () => this.editor.commands.command(({ state, dispatch }) => goToNextCell(1)(state, dispatch)),
      "Shift-Tab": () => this.editor.commands.command(({ state, dispatch }) => goToNextCell(-1)(state, dispatch)),
    };
  },
});

export const TableRow = Node.create({
  name: "tableRow",
  content: "(tableCell | tableHeader)+",

  parseHTML() {
    return [{ tag: "tr" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["tr", mergeAttributes(HTMLAttributes), 0];
  },
});

function cellAttributes() {
  return {
    colspan: {
      default: 1,
      parseHTML: (el: HTMLElement) => Number(el.getAttribute("colspan")) || 1,
      renderHTML: (attrs: Record<string, unknown>) => (attrs.colspan && attrs.colspan !== 1 ? { colspan: attrs.colspan } : {}),
    },
    rowspan: {
      default: 1,
      parseHTML: (el: HTMLElement) => Number(el.getAttribute("rowspan")) || 1,
      renderHTML: (attrs: Record<string, unknown>) => (attrs.rowspan && attrs.rowspan !== 1 ? { rowspan: attrs.rowspan } : {}),
    },
    colwidth: {
      default: null,
      parseHTML: () => null,
      renderHTML: () => ({}),
    },
  };
}

export const TableHeader = Node.create({
  name: "tableHeader",
  content: "block+",
  isolating: true,

  addAttributes() {
    return cellAttributes();
  },

  parseHTML() {
    return [{ tag: "th" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["th", mergeAttributes(HTMLAttributes), 0];
  },
});

export const TableCell = Node.create({
  name: "tableCell",
  content: "block+",
  isolating: true,

  addAttributes() {
    return cellAttributes();
  },

  parseHTML() {
    return [{ tag: "td" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["td", mergeAttributes(HTMLAttributes), 0];
  },
});

export const tableExtensions = [Table, TableRow, TableHeader, TableCell];

export function insertMarkdownTable(editor: Editor, rows = 3, cols = 3, colPrefix = "Col") {
  const headerCells = Array.from({ length: cols }, (_, i) => ({
    type: "tableHeader",
    content: [{ type: "paragraph", content: [{ type: "text", text: `${colPrefix} ${i + 1}` }] }],
  }));
  const bodyRows = Array.from({ length: Math.max(1, rows - 1) }, () => ({
    type: "tableRow",
    content: Array.from({ length: cols }, () => ({
      type: "tableCell",
      content: [{ type: "paragraph" }],
    })),
  }));
  editor
    .chain()
    .focus()
    .insertContent({
      type: "table",
      content: [{ type: "tableRow", content: headerCells }, ...bodyRows],
    })
    .run();
}

export function runTableCommand(editor: Editor, cmd: Command) {
  editor.chain().focus().command(({ state, dispatch }) => cmd(state, dispatch)).run();
}

export const tableCommands = {
  addRowBefore,
  addRowAfter,
  deleteRow,
  addColumnBefore,
  addColumnAfter,
  deleteColumn,
  deleteTable,
};
