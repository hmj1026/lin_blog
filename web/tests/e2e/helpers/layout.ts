import { expect, type Locator } from "@playwright/test";

/** 元素在主視窗 viewport 內的位置與尺寸。 */
export type Box = { x: number; y: number; width: number; height: number };

/**
 * 量測版面的唯一入口：在同一個時間點讀取所有元素，並等到連續兩次讀值相同才回傳。
 *
 * 分別呼叫多次 `boundingBox()` 會在兩次量測之間遇到捲動、字型或圖片載入，得到不屬於
 * 同一個畫面的座標；單次讀值也可能落在版面尚未穩定時。
 *
 * 所有元素必須在同一個 frame；`locators` 的每個值必須各自對應到一個元素。
 */
export async function readBoxes<K extends string>(locators: Record<K, Locator>): Promise<Record<K, Box>> {
  const names = Object.keys(locators) as K[];
  let previous = "";
  let boxes = {} as Record<K, Box>;

  await expect(async () => {
    const handles = await Promise.all(names.map((name) => locators[name].elementHandle({ timeout: 5_000 })));
    const [first] = handles;
    if (!first) throw new Error("readBoxes 至少需要一個元素");
    try {
      const measured = await first.evaluate(
        (_, elements) =>
          elements.map((element) => {
            const { x, y, width, height } = (element as Element).getBoundingClientRect();
            return { x, y, width, height };
          }),
        handles
      );
      const hidden = names.filter((_, index) => measured[index].width === 0 || measured[index].height === 0);
      expect(hidden, "尚未完成佈局的元素").toEqual([]);

      const current = JSON.stringify(measured);
      const settled = current === previous;
      previous = current;
      boxes = Object.fromEntries(names.map((name, index) => [name, measured[index]])) as Record<K, Box>;
      expect(settled, "版面位置尚未穩定").toBe(true);
    } finally {
      await Promise.all(handles.map((handle) => handle?.dispose()));
    }
  }).toPass({ timeout: 15_000, intervals: [250] });

  return boxes;
}
