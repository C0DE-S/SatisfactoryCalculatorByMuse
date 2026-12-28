/* ================= item and recipe search =================
   Names are found however they are typed: without regard to
   width, case, hiragana / katakana or the middle dot, and by
   the reading of their kanji, since the letters of a Japanese
   keyboard arrive in kana before they are converted */
var KANJI_READINGS = "鉄鉱石=てっこうせき 銅鉱石=どうこうせき 鉱石=こうせき 石灰岩=せっかいがん 石炭=せきたん 木炭=もくたん 原油=げんゆ 水晶=すいしょう 水=みず"
  + " 未加工=みかこう 石英=せきえい 窒素=ちっそ 強化=きょうか 鉄板=てっぱん 鋼鉄=こうてつ 鉄合金=てつごうきん 銅合金=どうごうきん 鉄=てつ 銅板=どうばん 銅粉=どうふん 銅=どう"
  + " 鋼梁=こうりょう 鋼管=こうかん 鋼板=こうはん 鋼=こう 梁=はり 被覆型=ひふくがた 被覆=ひふく 固定子=こていし 多目的=たもくてき 自動=じどう 燃料棒=ねんりょうぼう 燃料=ねんりょう"
  + " 廃重油=はいじゅうゆ 重油=じゅうゆ 合成樹脂=ごうせいじゅし 石油=せきゆ 回路基板=かいろきばん 高速=こうそく 溶液=ようえき 筐体=きょうたい 冷却装置=れいきゃくそうち 冷却=れいきゃく"
  + " 無線制御=むせんせいぎょ 無線接続=むせんせつぞく 自律制御=じりつせいぎょ 硫黄=いおう 葉=は 木=き 菌糸=きんし 固体=こたい 液体=えきたい 圧縮=あっしゅく 硫酸=りゅうさん 硝酸=しょうさん"
  + " 電磁制御棒=でんじせいぎょぼう 電磁接続棒=でんじせつぞくぼう 活性=かっせい 残留物=ざんりゅうぶつ 残留=ざんりゅう 励起=れいき 物質=ぶっしつ 三角板=さんかくばん 結晶化=けっしょうか 結晶=けっしょう"
  + " 溶融=ようゆう 溶解=ようかい 圧力変換=あつりょくへんかん 核=かく 時=とき 空=から 容器入り=ようきいり 容器=ようき 包装済み=ほうそうずみ 組立指揮=くみたてしき 磁界発生装置=じかいはっせいそうち"
  + " 熱推進型=ねつすいしんがた 熱交換器=ねつこうかんき 生化学=せいかがく 重ね合わせ=かさねあわせ 発振器=はっしんき 量子=りょうし 拡張=かくちょう 弾道=だんどう 変動機=へんどうき 異星=いせい"
  + " 廃棄物=はいきぶつ 非核分裂性=ひかくぶんれつせい 鋳造=ちゅうぞう 縫合=ほうごう 黒鉛電極=こくえんでんきょく 電極=でんきょく 希釈=きしゃく 絶縁=ぜつえん 電動=でんどう 純=じゅん 抽出=ちゅうしゅつ 精製=せいせい"
  + " 融合=ゆうごう 精密=せいみつ 成形=せいけい 接着=せっちゃく 蒸留=じょうりゅう 高密度=こうみつど"
  + " 製錬炉=せいれんろ 製作機=せいさくき 組立機=くみたてき 製造機=せいぞうき 鋳造炉=ちゅうぞうろ 精製機=せいせいき 混合機=こんごうき 粒子加速器=りゅうしかそくき 変換機=へんかんき 充填機=じゅうてんき";
var kanjiReading = null, kanjiPattern = null, searchHays = {};
function searchFold(v) {
  return v.normalize("NFKC").toLowerCase().replace(/・/g, "")
    .replace(/[\u3041-\u3096]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); });
}
/* a name ready to be searched: as written and as read */
function searchHay(text) {
  if (searchHays[text]) return searchHays[text];
  if (!kanjiReading) {
    kanjiReading = {};
    KANJI_READINGS.split(" ").forEach(function (pair) {
      var p = pair.split("=");
      kanjiReading[p[0]] = p[1];
    });
    /* the longest word first: 鉄鉱石 before 鉄 */
    kanjiPattern = new RegExp(Object.keys(kanjiReading).sort(function (a, b) { return b.length - a.length; }).join("|"), "g");
  }
  return searchHays[text] = searchFold(text + " " + text.replace(kanjiPattern, function (w) { return kanjiReading[w]; }));
}
/* every word of the query, in any order */
function searchHit(text, query) {
  var hay = searchHay(text);
  return searchFold(query).split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
}
