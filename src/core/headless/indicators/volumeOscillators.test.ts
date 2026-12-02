import { describe, expect, it } from "vitest";
import {
  accumulationDistribution,
  chaikinMoneyFlow,
  chaikinOscillator,
  elderForceIndex,
  moneyFlowIndex,
  volumeOscillator,
} from "./volumeIndicators";
import {
  balanceOfPower,
  fisherTransform,
  priceOscillator,
  ultimateOscillator,
} from "./oscillators";
import { expectClose, fixtureBars, runCalc } from "./indicatorTestUtils";

const bars = fixtureBars();

describe("volume and oscillator indicators", () => {
  it("ADL accumulates independently calculated money-flow volume", () => {
    const result = runCalc(accumulationDistribution, bars);
    const expected = [0, 50, 116.66666666666666, 100, 66.66666666666667, 66.66666666666667];
    result.forEach((row, index) => expectClose(row.adl, expected[index]));
  });

  it("CMF matches rolling money-flow/volume ratios", () => {
    const result = runCalc(chaikinMoneyFlow, bars, [2]);
    expect(result[0].cmf).toBeNull();
    expectClose(result[1].cmf, 0.2);
    expectClose(result[2].cmf, 1 / 3);
    expectClose(result[3].cmf, 0.2);
    expectClose(result[4].cmf, -1 / 3);
    expectClose(result[5].cmf, -5 / 33);
  });

  it("ChaikinOscillator matches EMA(ADL) fast-minus-slow fixtures", () => {
    const result = runCalc(chaikinOscillator, bars, [2, 3]);
    expect(result[1].oscillator).toBeNull();
    expectClose(result[2].oscillator, 30.55555555555555);
    expectClose(result[3].oscillator, 17.59259259259258);
    expectClose(result[4].oscillator, 4.012345679012341);
    expectClose(result[5].oscillator, 0.4115226337448661);
  });

  it("MFI matches positive/negative money-flow fixtures", () => {
    const result = runCalc(moneyFlowIndex, bars, [2]);
    expect(result[1].mfi).toBeNull();
    expectClose(result[2].mfi, 100);
    expectClose(result[3].mfi, 80.45977011494253);
    expectClose(result[4].mfi, 0);
    expectClose(result[5].mfi, 0);
  });

  it("UltimateOscillator matches 1/2/3 weighted fixtures", () => {
    const result = runCalc(ultimateOscillator, bars, [1, 2, 3]);
    expect(result[1].uo).toBeNull();
    expectClose(result[2].uo, 66.07142857142857);
    expectClose(result[3].uo, 41.269841269841265);
    expectClose(result[4].uo, 34.920634920634924);
    expectClose(result[5].uo, 45.357142857142854);
  });

  it("PriceOscillator matches PPO oscillator/signal/histogram fixtures", () => {
    const result = runCalc(priceOscillator, bars, [1, 2, 2]);
    expectClose(result[1].oscillator, 10);
    expectClose(result[2].oscillator, 5.882352941176465);
    expectClose(result[2].signal, 7.941176470588232);
    expectClose(result[2].histogram, -2.058823529411767);
    expectClose(result[5].histogram, 0.16710315562539724);
  });

  it("VolumeOscillator matches PVO oscillator/signal/histogram fixtures", () => {
    const result = runCalc(volumeOscillator, bars, [1, 2, 2]);
    expectClose(result[1].oscillator, 20);
    expectClose(result[2].oscillator, 14.285714285714286);
    expectClose(result[2].signal, 17.142857142857142);
    expectClose(result[2].histogram, -2.857142857142856);
    expectClose(result[5].histogram, 4.3486722564152505);
  });

  it("BalanceOfPower matches raw and SMA-smoothed fixtures", () => {
    const result = runCalc(balanceOfPower, bars, [2]);
    expect(result.map((row) => row.bop)).toEqual([
      0, 1 / 3, 1 / 3, -1 / 3, -1 / 3, 0,
    ]);
    expectClose(result[1].average, 1 / 6);
    expectClose(result[2].average, 1 / 3);
    expectClose(result[4].average, -1 / 3);
  });

  it("ElderForceIndex matches EMA-smoothed volume momentum fixtures", () => {
    const result = runCalc(elderForceIndex, bars, [2]);
    expect(result[1].efi).toBeNull();
    expectClose(result[2].efi, 250);
    expectClose(result[3].efi, 50);
    expectClose(result[4].efi, -50);
    expectClose(result[5].efi, -16.666666666666664);
  });

  it("FisherTransform matches recursive Ehlers fixtures", () => {
    const result = runCalc(fisherTransform, bars, [2]);
    expect(result[0].fisher).toBeNull();
    expectClose(result[1].fisher, 0.34282825441539394);
    expect(result[1].trigger).toBeNull();
    expectClose(result[2].fisher, 0.7913738721291064);
    expectClose(result[2].trigger, 0.34282825441539394);
    expectClose(result[5].fisher, -0.2519203535365671);
    expectClose(result[5].trigger, 0.3088132378325109);
  });

  it("rejects invalid oscillator parameters", () => {
    const templates = [
      chaikinMoneyFlow,
      chaikinOscillator,
      moneyFlowIndex,
      volumeOscillator,
      elderForceIndex,
      ultimateOscillator,
      priceOscillator,
      balanceOfPower,
      fisherTransform,
    ];
    for (const template of templates) {
      const invalid = runCalc(template, bars, [0, 0, 0].slice(0, template.calcParams.length));
      expect(invalid.every((row) => Object.values(row).every((value) => value === null))).toBe(true);
    }
  });
});
