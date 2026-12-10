import type { Rpc } from "@opencode/plugin/rpc"

const snapshotSchema = {
  type: "object",
  additionalProperties: true,
} as const

const snapshotOutputSchema = {
  type: "object",
  properties: { snapshot: snapshotSchema },
  required: ["snapshot"],
  additionalProperties: true,
} as const

const emptyObjectInput = {
  type: "object",
  additionalProperties: false,
} as const

export const DashboardRpc = {
  id: "opencode-context-dashboard",
  methods: {
    snapshot: {
      input: emptyObjectInput,
      output: snapshotOutputSchema,
    },
    refresh: {
      input: {
        type: "object",
        properties: {
          reason: { type: "string", enum: ["startup", "poll", "turn", "manual", "credential"] },
        },
        required: ["reason"],
        additionalProperties: false,
      },
      output: snapshotOutputSchema,
    },
  },
  events: {
    changed: { schema: snapshotOutputSchema },
  },
} satisfies Rpc.PortableDefinition

export type DashboardRefreshReason = "startup" | "poll" | "turn" | "manual" | "credential"
