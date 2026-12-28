# SatisfactoryCalculatorByMuse

## 構成

公開しているのは `index.html` 1ファイルですが、これは `src/` のファイルから自動で作ったものです。
**直すときは `index.html` ではなく `src/` を編集し**、次のコマンドで作り直して、両方を一緒にコミットします（追加のインストールは不要です）。

```sh
npm run build
```

作り直しを忘れると、テストが失敗します。

| 場所 | 内容 |
| --- | --- |
| `src/index.html` | 画面の骨組みと、各ファイルを読み込む順番 |
| `src/styles/` | 見た目（CSS）。タブや部品ごとに分かれています |
| `src/js/data/` | 品目・レシピ・機械・研究などのゲームのデータ |
| `src/js/calc/` | 生産量・クロック・レシピ探索の計算 |
| `src/js/layout/` | 配置レイアウトの組み立てと描画 |
| `src/js/tools/` | 道具タブ（バランサー・配電マップ・発電計算・配置レイアウト） |
| `src/js/ui/` | そのほかの画面の表示と操作、保存、GitHub同期、共有コード |
| `src/icons/` | アイコン画像。ファイル名が品目のidになります |

- ファイルは `src/index.html` に書いた順につながり、1つのプログラムになります。名前（関数・変数）は全ファイルで共通です。
- ファイルを足したら、`src/index.html` に `/* @include js/フォルダー/名前.js */` の行を加えます。`src/icons/` の画像だけは、置くだけで入ります。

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
