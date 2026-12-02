import { describe, expect, it } from "vitest";
import { normalizeScriptEditorDraft } from "./script-persistence";

describe("script editor persistence validation", () => {
  it("accepts a complete valid draft", () => {
    expect(
      normalizeScriptEditorDraft({
        code: "return dataList",
        scriptName: "Draft",
        params: "14",
        placement: "main",
      }),
    ).toEqual({
      code: "return dataList",
      scriptName: "Draft",
      params: "14",
      placement: "main",
    });
  });

  it("rejects partial drafts, invalid placement, and oversized fields", () => {
    expect(normalizeScriptEditorDraft(null)).toBeNull();
    expect(normalizeScriptEditorDraft({ code: "return dataList" })).toBeNull();
    expect(
      normalizeScriptEditorDraft({
        code: "return dataList",
        scriptName: "Draft",
        params: "14",
        placement: " sideways ",
      }),
    ).toBeNull();
    expect(
      normalizeScriptEditorDraft({
        code: "x".repeat(50_001),
        scriptName: "Draft",
        params: "14",
        placement: "sub",
      }),
    ).toBeNull();
  });
});
