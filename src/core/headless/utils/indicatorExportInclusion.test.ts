import { describe, expect, it } from "vitest";
import * as registered from "../indicators";
import { fixtureBars, runCalc } from "../indicators/indicatorTestUtils";
import { buildChartDataExport, buildIndicatorColumnDescriptors } from "./chartDataExport";

const templates = Object.values(registered).filter(
  (template): template is (typeof registered)[keyof typeof registered] =>
    typeof template === "object" && template !== null && typeof (template as { name?: unknown }).name === "string",
);

describe("custom indicator export inclusion", () => {
  it("exports one deterministic column for every static figure of every registered custom template", () => {
    expect(templates.length).toBeGreaterThanOrEqual(50);
    const dataList = fixtureBars();

    for (const template of templates) {
      const result = runCalc(template, dataList);
      expect(result, `${template.name} result length`).toHaveLength(dataList.length);
      const figureKeys = (template.figures ?? []).map((figure) => figure.key);
      expect(figureKeys.length, `${template.name} figures`).toBeGreaterThan(0);

      const exportIndicator = {
        name: template.name,
        shortName: template.shortName ?? template.name,
        calcParams: template.calcParams,
        result,
        figures: template.figures,
        precision: typeof template.precision === "number" ? template.precision : 4,
        visible: true,
      };
      const prepared = buildChartDataExport({
        dataList,
        indicators: [exportIndicator as never],
        timezone: "Etc/UTC",
      });
      const descriptors = buildIndicatorColumnDescriptors([exportIndicator as never]);
      expect(descriptors, template.name).toHaveLength(figureKeys.length);
      for (const descriptor of descriptors) {
        expect(prepared.columns.some((column) => column.key === descriptor.columnName), `${template.name}:${descriptor.columnName}`).toBe(true);
      }
      // Undocumented metadata may still be present for drawing logic, but all
      // declared figure values must exist as properties in every result row.
      for (const row of result) {
        for (const key of figureKeys) expect(row, `${template.name}.${key}`).toHaveProperty(key);
      }
    }
  });
});
