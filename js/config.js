// API の場所。127.0.0.1 で開いたときは、手元の開発用 API（npm run dev:api）を使う。
globalThis.WORKSHIFT_API = location.hostname === '127.0.0.1' ? 'http://127.0.0.1:8787' : 'https://br-mute-recipe-bsbh5x79-api.compute.c-7.ap-southeast-1.aws.neon.tech';
