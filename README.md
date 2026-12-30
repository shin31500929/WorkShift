# WorkShift

ミツバチと一緒に進めるやることリスト。

公開ページ: https://shin31500929.github.io/WorkShift/

- 画面は GitHub Pages（`main` ブランチの直下をそのまま配信）
- ログイン・同期・通知の API は Neon Functions、データは Neon の Postgres（プロジェクト名 `workshift`）
- ログインしなくても使えます。その場合、データはブラウザの localStorage だけに保存されます

## 繰り返し

やることに「毎日・毎週・毎月」の繰り返しを付けられます（期限が必要です）。

- 完了にすると、次の期限のやることが自動で出ます。完了しないうちは次の回を出さないので、たまりません
- 期限を過ぎて完了したときは、今日以降でいちばん早い回まで飛ばします
- 毎日のやることの次の回は、当日になるまでリストに出しません（カレンダーには出ます）
- 29〜31日の毎月の繰り返しは、その日がない月は末日にします
- 止めるには、まだ完了していない回を削除するか、繰り返しを「なし」にします

## ファイル

- `js/logic.js` … 期限の赤さ、ミツバチの元気、絞り込み、繰り返し、データの検証と結合のルール
- `js/bee.js` … ミツバチの絵（5段階）
- `js/sync.js` … ログイン、同期（表示中は10秒ごと）、期限の通知の登録
- `js/app.js` … 画面
- `js/config.js` … API の場所
- `sw.js` … オフライン表示と通知の受信
- `server/` … API（`api.mjs`）、Google ログインの確認（`google.mjs`）、通知の暗号化（`webpush.mjs`）、テーブル定義（`schema.sql`）

## 開発

```bash
npm install
npm test
npm run dev:api
python3 -m http.server 4173 --bind 127.0.0.1
```

`http://127.0.0.1:4173` で開くと手元の API（データはメモリ上だけ）を、`http://localhost:4173` で開くと本番の API を使います。
手元の API では、Google の代わりに開発用の偽ログイン画面が開きます。

## Google ログインの設定

Google Cloud の「ウェブ アプリケーション」用クライアント ID を、Neon の関数 `api` の設定 `GOOGLE_CLIENT_ID` に入れます。
クライアント シークレットは使いません。承認済みのリダイレクト URI は次の2つです。

- `https://shin31500929.github.io/WorkShift/`
- `http://localhost:4173/`

サーバーには Google のアカウント番号だけを保存し、メールアドレスは保存しません。

## API の更新

`npm run build:api` で作られる `dist/index.mjs` を zip にして、Neon の関数 `api` にデプロイします。
期限の通知は、毎時0分に Neon のトリガー `due-reminders` が `POST /cron` を呼び出して送ります。
設定画面はなく、ログイン中に期限付きのやることを保存したとき、ブラウザの許可を求めて登録します。届くのは毎朝8時ごろです。
通知の署名鍵は初回に自動で作られ、`settings` テーブルに保存されます。
