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

const metricsOutputSchema = {
  type: "object",
  properties: { metrics: snapshotSchema },
  required: ["metrics"],
  additionalProperties: true,
} as const

const policyOutputSchema = {
  type: "object",
  properties: { policy: snapshotSchema },
  required: ["policy"],
  additionalProperties: true,
} as const

export const DashboardRpc = {
  id: "opencode-context-dashboard",
  methods: {
    snapshot: {
      input: emptyObjectInput,
      output: snapshotOutputSchema,
    },
    metrics: {
      input: emptyObjectInput,
      output: metricsOutputSchema,
    },
    contextPolicy: {
      input: emptyObjectInput,
      output: policyOutputSchema,
    },
    setContextPolicy: {
      input: {
        type: "object",
        properties: {
          strategy: { type: "string", enum: ["inherit", "subscription", "conservative", "extended", "maximum"] },
        },
        required: ["strategy"],
        additionalProperties: false,
      },
      output: policyOutputSchema,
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
    metricsChanged: { schema: metricsOutputSchema },
    contextPolicyChanged: { schema: policyOutputSchema },
  },
} satisfies Rpc.PortableDefinition

export type DashboardRefreshReason = "startup" | "poll" | "turn" | "manual" | "credential"
