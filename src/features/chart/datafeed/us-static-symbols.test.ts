import { describe, expect, it } from "vitest";
import { rankStaticUsListings } from "./us-static-symbols";

const rows = [
  { row: { s: "AAPL", n: "Apple Inc.", sec: "Technology" }, assetType: "EQUITY" as const },
  { row: { s: "APLE", n: "Apple Hospitality REIT" }, assetType: "EQUITY" as const },
  { row: { s: "MSFT", n: "Microsoft Corporation" }, assetType: "EQUITY" as const },
  { row: { s: "AAPU", n: "Direxion Daily AAPL Bull ETF" }, assetType: "ETF" as const },
];

describe("static US symbol metadata ranking", () => {
  it("ranks ticker prefixes before substring and name matches", () => {
    expect(rankStaticUsListings(rows, "AAP").map((row) => row.ticker)).toEqual(["AAPL", "AAPU"]);
    expect(rankStaticUsListings(rows, "apple").map((row) => row.ticker)).toEqual(["AAPL", "APLE"]);
  });

  it("maps sector and asset type metadata without requiring network access", () => {
    const [apple] = rankStaticUsListings(rows, "AAPL", 1);
    expect(apple).toMatchObject({
      ticker: "AAPL",
      name: "Apple Inc.",
      exchange: "US Stocks",
      assetType: "EQUITY",
      sector: "Technology",
      pricePrecision: 2,
    });
  });
});
