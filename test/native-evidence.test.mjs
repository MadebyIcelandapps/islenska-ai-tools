import { test } from "node:test";
import assert from "node:assert/strict";
import { BACKEND, CORPORA, buildQueryUrl, fetchHits, parseRetryAfterMs, recentQuery } from "../scripts/native-evidence.mjs";

test("Korp API backend uses live /korp-api endpoint instead of deprecated :1234 port", () => {
  assert.equal(BACKEND, "https://malheildir.arnastofnun.is/korp-api");
  assert.equal(BACKEND.includes(":1234"), false);
  const url = buildQueryUrl('[word="mér" %c][word="finnst" %c]');
  assert.equal(url.origin + url.pathname, "https://malheildir.arnastofnun.is/korp-api/query");
  assert.equal(url.searchParams.get("corpus"), CORPORA.join(","));
  assert.equal(url.searchParams.get("start"), "0");
  assert.equal(url.searchParams.get("end"), "0");
});

test("recentQuery adds 2018-01-01 filter to each CQP token", () => {
  assert.equal(
    recentQuery('[word="mér" %c][word="finnst" %c]'),
    '[word="mér" %c & int(_.text_datefrom) >= 20180101][word="finnst" %c & int(_.text_datefrom) >= 20180101]',
  );
  assert.equal(recentQuery("[]"), "[int(_.text_datefrom) >= 20180101]");
});

test("parseRetryAfterMs handles numeric seconds, HTTP dates and empty headers", () => {
  assert.equal(parseRetryAfterMs(null), 0);
  assert.equal(parseRetryAfterMs("45"), 45_000);
  const now = Date.UTC(2026, 11, 19, 18, 0, 0);
  assert.equal(parseRetryAfterMs("Sat, 19 Dec 2026 18:01:00 GMT", now), 60_000);
});

test("fetchHits retries HTTP 429 with backoff and parses hits cleanly", async () => {
  let calls = 0;
  const sleeps = [];
  const mockFetch = async () => {
    calls++;
    if (calls === 1) {
      return {
        status: 429,
        ok: false,
        headers: new Headers({ "retry-after": "2" }),
        body: { cancel: async () => {} },
      };
    }
    return {
      status: 200,
      ok: true,
      headers: new Headers(),
      json: async () => ({ hits: 58439 }),
    };
  };
  const count = await fetchHits('[word="mér" %c][word="finnst" %c]', {
    fetchImpl: mockFetch,
    sleep: async (ms) => { sleeps.push(ms); },
  });
  assert.equal(count, 58439);
  assert.equal(calls, 2);
  assert.equal(sleeps.length, 1);
  assert.ok(sleeps[0] >= 30_000);
});
