# WorkShift

ミツバチと一緒に進めるやることリスト。

公開ページ: https://shin31500929.github.io/WorkShift/

- 画面は GitHub Pages（`main` ブランチの直下をそのまま配信）
- ログイン・同期・通知の API は Neon Functions、データは Neon の Postgres（プロジェクト名 `workshift`）
- ログインしなくても使えます。その場合、データはブラウザの localStorage だけに保存されます

## ファイル

- `js/logic.js` … 期限の赤さ、ミツバチの元気、絞り込み、データの検証と結合のルール
- `js/bee.js` … ミツバチの絵（5段階）
- `js/sync.js` … ログイン、同期、通知の登録
- `js/app.js` … 画面
- `js/config.js` … API の場所
- `sw.js` … オフライン表示と通知の受信
- `server/` … API（`api.mjs`）、通知の暗号化（`webpush.mjs`）、テーブル定義（`schema.sql`）

## 開発

```bash
npm install
npm test
npm run dev:api
python3 -m http.server 4173 --bind 127.0.0.1
```

`http://127.0.0.1:4173` で開くと手元の API（データはメモリ上だけ）を、`http://localhost:4173` で開くと本番の API を使います。

## API の更新

`npm run build:api` で作られる `dist/index.mjs` を zip にして、Neon の関数 `api` にデプロイします。
期限の通知は、毎時0分に Neon のトリガー `due-reminders` が `POST /cron` を呼び出して送ります。
通知の署名鍵は初回に自動で作られ、`settings` テーブルに保存されます。
