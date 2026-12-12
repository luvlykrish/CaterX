// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ verify: vi.fn() }));
vi.mock("@/lib/auth.server", () => ({ verifySessionToken: state.verify }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    validator: (validate: (input: unknown) => unknown) => ({
      handler: (handler: (context: { data: unknown }) => unknown) =>
        (request: { data: unknown }) => handler({ data: validate(request.data) }),
    }),
  }),
}));

import { recommendMenu } from "@/lib/menu-advisor.functions";

const input = {
  eventType: "Corporate Lunch" as const, guests: 100, diet: "Pure Veg" as const,
  mealFormat: "Thali Box" as const, budgetPerPerson: null, dietaryNeeds: "",
  description: "A festive lunch for our team.",
};
const originalKey = process.env["OPENAI_API_KEY"];

afterEach(() => {
  if (originalKey === undefined) delete process.env["OPENAI_API_KEY"];
  else process.env["OPENAI_API_KEY"] = originalKey;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("menu planner authentication", () => {
  it("rejects unauthorized requests before fallback or OpenAI", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    state.verify.mockResolvedValue(null);
    for (const key of ["", "test-key"]) {
      process.env["OPENAI_API_KEY"] = key;
      for (const token of [null, "invalid", "expired", "unverified"]) {
        await expect(recommendMenu({ data: { ...input, token } })).rejects.toThrow("Unauthorized");
      }
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("returns standard menus to verified users when OpenAI is not configured", async () => {
    delete process.env["OPENAI_API_KEY"];
    state.verify.mockResolvedValue({ id: "user-id", email: "user@example.test", role: "user" });
    const result = await recommendMenu({ data: { ...input, token: "verified" } });
    expect(state.verify).toHaveBeenCalledWith("verified");
    expect(result.success && result.source).toBe("standard");
    expect(result.success && result.options).toHaveLength(3);
  });

  it("does not include the session token in an OpenAI request", async () => {
    process.env["OPENAI_API_KEY"] = "test-key";
    state.verify.mockResolvedValue({ id: "user-id", email: "user@example.test", role: "user" });
    const option = {
      headline: "Lunch", summary: "A lunch menu", mealFormat: "Thali Box",
      menu: ["Starter", "Main", "Sides", "Dessert"].map((course) => ({ course, name: "Dish", description: "Description" })),
      dietaryNotes: [], practicalNotes: [], budgetGuidance: "Confirm the price.",
    };
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ options: [option, option, option] }) } }] }),
    });
    vi.stubGlobal("fetch", fetchSpy);
    const result = await recommendMenu({ data: { ...input, token: "secret-session-token" } });
    expect(result.success && result.source).toBe("ai");
    const request = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    expect(String(request.body)).not.toContain("secret-session-token");
  });
});
