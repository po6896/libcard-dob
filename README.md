# libcard-dob

カード対戦ワールドの「デッキオリジナルボーナス」の採用率を集める小さな集計。

- `worker/` Cloudflare Worker。ワールドが札ごとの URL を GET すると、日ごとに数える。IP は保存せず、日替わりの塩で混ぜた印を 1 日の上限に使い、2 日で消す
- `docs/usage.json` 直近 14 日の札ごとの採用率。6 時間おきに GitHub Actions が Worker の `/stats.json` を写す。札は 8 桁の印で、名前は載せない
