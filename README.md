# SatisfactoryCalculatorByMuse

## テスト

Node.js 22以降で実行します。GitHubでは、プルリクエストとmainへの反映のたびに両方が自動で実行されます。

計算のテスト（追加のインストールは不要です）：

```sh
node --test tests/*.test.js
```

画面のテスト（配置図の描画と画面操作を、実際のブラウザで確かめます）：

```sh
npm ci
npx playwright install chromium
npm run test:browser
```

### 表示の記録

配置図・計算結果・進捗・道具の表示は `tests/browser/snapshots/` の記録と比べます。
表示を意図して変えたときは、次のコマンドで記録を更新し、差分が意図どおりか確かめてから一緒にコミットします。
意図していない違いが出たときは、記録を更新せずに原因を直します。

```sh
UPDATE_SNAPSHOTS=1 npm run test:browser
```
