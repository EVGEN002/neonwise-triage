import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { server } from "./server.mjs";

let url;
before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${server.address().port}/api/triage`;
});
after(() => new Promise(resolve => server.close(resolve)));

async function post(body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  return { code: response.status, data: await response.json() };
}

test("API отклоняет битый JSON и заявки без текста", async () => {
  for (const body of ["", "{", "null", "{}", '{"text":42}', '{"text":""}', '{"text":"  "}']) {
    assert.deepEqual(await post(body), { code: 400, data: { status: "invalid_input" } }, body);
  }
});

test("API возвращает тему и непустой черновик", async () => {
  for (const [text, topic] of [["Доставка", "delivery"], ["Цена", "pricing"], ["Привет", "other"]]) {
    const { code, data } = await post(JSON.stringify({ text }));
    assert.equal(code, 200);
    assert.equal(data.status, "ready");
    assert.equal(data.topic, topic);
    assert.match(data.draft, /\S/);
  }
});

for (const marker of ["[timeout]", "[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`Ручной разбор при ${marker}`, async () => {
    const start = performance.now();
    const response = await post(JSON.stringify({ text: marker }));
    if (marker === "[timeout]") {
      // Допуск на HTTP и планировщик. Имитатор без отмены ждёт 1200 мс.
      assert.ok(performance.now() - start < 900, "API слишком долго ожидал модель");
    }
    assert.deepEqual(response, { code: 200, data: { status: "manual_review", topic: null, draft: null } });
  });
}
