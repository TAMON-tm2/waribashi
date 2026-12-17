// わりばし：割り箸を割るだけのゲーム
// 割れ目を上から下へ指でなぞると割れる。木目のかたむきで割れ目が横へずれていくので、指で逆へ寄せてまっすぐ割る。
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Dimensions, Linking, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, Vibration, View } from 'react-native';
import Svg, { ClipPath, Defs, G, Line, Polygon, Polyline } from 'react-native-svg';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { LangToggle, useDocTitle, useLang } from './lang';

const KEY = 'waribashi:v1';
const H = Math.min(440, Math.round(Dimensions.get('window').height * 0.5)); // 箸の長さ
const W_TOP = 64; // 上の太さ（2 本ぶん）
const W_BOT = 44; // 先の太さ
const AW = 280; // 描く範囲の幅
const PAD = 24;
const AH = H + PAD * 2;
const CX = AW / 2;
const NOTCH = Math.round(H * 0.07); // はじめから入っている切れ込み
const FOLLOW = 0.5; // 指の横の動きが割れ目に効く割合

const hw = (y) => (W_TOP + (W_BOT - W_TOP) * Math.max(0, Math.min(1, y / H))) / 2;
const P = (x, y) => `${(CX + x).toFixed(1)},${(PAD + y).toFixed(1)}`;

function newStick() {
  const sign = Math.random() < 0.5 ? -1 : 1;
  return { bias: sign * (0.01 + Math.random() * 0.025), pts: [{ x: 0, y: 0 }, { x: 0, y: NOTCH }], done: false, broke: 0,
    t0: 0, t1: 0, corr: 0, early: false }; // 性格診断用：割りはじめ・割れた時刻、指で横に寄せた量、途中で手を離したか
}

// 割れ目を toY まで伸ばす。fdx は指の横の動き、slope を渡すとその向きで伸ばす（手を離したあとの勢い）
function extend(st, toY, fdx, slope) {
  let last = st.pts[st.pts.length - 1];
  const dist = Math.min(toY, H) - last.y;
  if (dist <= 0) return;
  if (!st.t0) st.t0 = Date.now();
  if (slope == null) st.corr += Math.abs(fdx);
  const n = Math.ceil(dist / 6);
  const seg = dist / n;
  for (let i = 0; i < n; i++) {
    const y = Math.min(H, last.y + seg);
    const drift = slope != null ? slope * seg : st.bias * seg + (fdx / n) * FOLLOW;
    let x = last.x + drift + (Math.random() - 0.5) * 0.25 * seg;
    const lim = hw(y);
    if (Math.abs(x) >= lim) {
      x = Math.sign(x) * lim;
      st.pts.push({ x, y });
      st.broke = Math.sign(x);
      st.done = true;
      return;
    }
    last = { x, y };
    st.pts.push(last);
    if (y >= H) { st.done = true; return; }
  }
}

// 手を離したとき：それまでの割れ目の向きのまま最後まで割れる
function snap(st) {
  const p = st.pts;
  const a = p[p.length - 1];
  const b = p.find((q) => q.y >= a.y - 40) || p[0];
  const slope = a.y - b.y > 1 ? (a.x - b.x) / (a.y - b.y) : st.bias;
  st.early = true;
  extend(st, H, 0, slope);
}

// 割り方で性格診断（上から順に当てはまったものになる）。name（日本語）は記録のキーにも使う
const TYPES = [
  { name: '豪快チャレンジャー', emoji: '💥', test: (m) => m.broke,
    text: '思い切りのよさはピカイチ。細かいことは気にせず前へ進み、失敗も笑い話に変えられる人です。',
    en: ['Bold Challenger', "Fearless and decisive. You don't sweat the details, and you can turn any mishap into a good story."] },
  { name: 'せっかち決断派', emoji: '⚡', test: (m) => m.early,
    text: '途中で手を離して、あとは勢いにおまかせ。決めるのが早く、結果は運と流れに任せられる人です。',
    en: ['Quick Decider', 'You let go halfway and trusted the momentum. You decide fast and let luck and flow handle the rest.'] },
  { name: '職人肌の完璧主義', emoji: '🔨', test: (m) => m.score >= 95 && m.corr >= 25,
    text: '木目を読み、指でこまめに直しながら仕上げました。手間を惜しまず、納得いくまで突きつめる人です。',
    en: ['Meticulous Craftsperson', 'You read the grain and kept correcting as you went. You take the time to get things exactly right.'] },
  { name: '天性の強運', emoji: '🍀', test: (m) => m.score >= 95,
    text: 'ほとんど何もしていないのに、きれいに割れました。自然体でいるだけで、物事がうまく回る人です。',
    en: ['Born Lucky', 'You barely did a thing, yet it split perfectly. Things just tend to go your way when you are yourself.'] },
  { name: '気配りしすぎ', emoji: '🌀', test: (m) => m.corr >= 50 && m.score < 75,
    text: '指でたくさん直そうとして、かえってずれてしまいました。人に気を遣いすぎて疲れやすい、やさしい人です。',
    en: ['Over-Considerate', 'You corrected so much that it drifted the other way. Kind-hearted, but caring for everyone can wear you out.'] },
  { name: 'スピード勝負派', emoji: '🏃', test: (m) => m.sec < 0.5,
    text: 'あっという間に割り切りました。迷うより先に動き、テンポのよさでまわりを引っぱる人です。',
    en: ['Speed Runner', 'Done in a flash. You act before you hesitate, and your pace pulls others along.'] },
  { name: 'じっくり慎重派', emoji: '🐢', test: (m) => m.sec > 2.5,
    text: 'ゆっくり確かめながら割りました。石橋をたたいて渡る、まわりから信頼される人です。',
    en: ['Careful and Steady', 'You took your time and checked every step. People trust you because you never cut corners.'] },
  { name: '堅実バランス型', emoji: '⚖️', test: (m) => m.score >= 80,
    text: '速さも仕上がりもちょうどよく、手堅くまとめました。何をやっても安定して結果を出せる人です。',
    en: ['Reliable All-Rounder', 'Good speed, good finish. You deliver steady results whatever you do.'] },
  { name: 'おおらかマイペース型', emoji: '☁️', test: () => true,
    text: '少しくらいいびつでも気にしません。自分のペースを大事にする、いっしょにいて楽な人です。',
    en: ['Easygoing Free Spirit', "A little unevenness doesn't bother you. You go at your own pace and are easy to be around."] },
];

// 画面の言葉
const T = {
  ja: {
    title: 'わりばし', docTitle: 'わりばし｜割り方で性格診断',
    stats: (s) => `割った数 ${s.count} 膳　ベスト ${s.best} 点　神割り ${s.god} 回`,
    res: { god: '神割り！', clean: 'きれいに割れた', ok: 'まあまあ', uneven: 'ちょっといびつ', broke: '折れちゃった…' },
    brokeSub: '割れ目が横にそれました',
    score: (n) => `${n} 点`, newBest: '　🎉 ベスト更新',
    ratio: (l, r) => `左右の太さ ${l} : ${r}`,
    hintStart: '割れ目を 上から下へ 指でなぞって割ろう', hintGo: 'そのまま下まで！',
    hintSub: '木目のかたむきに引っぱられるので、指で逆へ寄せてまっすぐに',
    cardHead: '割り方でわかる あなたの性格',
    basis: (m) => `速さ ${m.sec.toFixed(1)} 秒・指で寄せた量 ${m.corr}・${m.early ? '途中で手を離した' : '最後までなぞった'}`,
    top: (n, t, k) => `これまで ${n} 膳でいちばん多いのは「${t}」（${k} 回）`,
    next: '次の割り箸', seeResult: '結果を見る',
    round: (i, n) => `${i} / ${n} 膳目`,
    finalTitle: (n) => `${n} 膳の結果`,
    total: (t) => `合計 ${t} 点`,
    avg: (a, g, max) => `${max} 点満点　平均 ${a} 点　神割り ${g} 回`,
    bestTotal: '🎉 自己ベスト',
    finalHead: (n) => `${n} 膳の割り方でわかる あなたの性格`,
    finalCount: (k, n) => `${n} 膳のうち ${k} 回このタイプでした`,
    record: (g, b) => `これまで ${g} ゲーム　最高 ${b} 点`,
    again: (n) => `もう一度 ${n} 膳割る`,
    share: '結果をXでシェア',
    shareText: (score, diag, n) => `わりばし ${n}膳で${score}点「${diag}」でした。割り方で性格が分かるらしい #わりばし診断`,
    shareUrl: 'https://tamon-tm2.github.io/waribashi/',
  },
  en: {
    title: 'Waribashi', docTitle: 'Waribashi | The chopstick-splitting game',
    stats: (s) => `Split ${s.count}　Best ${s.best} pts　Perfect ${s.god}`,
    res: { god: 'Perfect split!', clean: 'Clean split', ok: 'Not bad', uneven: 'A bit uneven', broke: 'Snapped…' },
    brokeSub: 'The crack ran off the side',
    score: (n) => `${n} pts`, newBest: '　🎉 New best',
    ratio: (l, r) => `Left : right thickness  ${l} : ${r}`,
    hintStart: 'Trace the crack from top to bottom to split it', hintGo: 'Keep going all the way!',
    hintSub: 'The wood grain pulls the crack sideways — steer the other way to keep it straight',
    cardHead: 'What your split says about you',
    basis: (m) => `Speed ${m.sec.toFixed(1)}s · Steering ${m.corr} · ${m.early ? 'Let go early' : 'Traced to the end'}`,
    top: (n, t, k) => `Most common in your ${n} splits: "${t}" (${k} times)`,
    next: 'Next pair', seeResult: 'See results',
    round: (i, n) => `Pair ${i} of ${n}`,
    finalTitle: (n) => `Your ${n} splits`,
    total: (t) => `Total ${t} pts`,
    avg: (a, g, max) => `Out of ${max}　Average ${a}　Perfect ${g}`,
    bestTotal: '🎉 Personal best',
    finalHead: (n) => `What your ${n} splits say about you`,
    finalCount: (k, n) => `This type came up ${k} of ${n} times`,
    record: (g, b) => `Games played ${g}　Best total ${b}`,
    again: (n) => `Play again (${n} pairs)`,
    share: 'Share result on X',
    shareText: (score, diag, n) => `I scored ${score} over ${n} pairs on Waribashi — "${diag}". Apparently how you split chopsticks reveals your personality #webgamedev`,
    shareUrl: 'https://tamon-tm2.github.io/waribashi/?lang=en',
  },
};
const typeName = (t, lang) => (lang === 'en' ? t.en[0] : t.name);
const ROUND = 5; // 1 ゲームで割る膳数

// 1 ゲームのまとめの性格：いちばん多く出たタイプ（同じ数なら TYPES の上にあるほう）
function topOfGame(types) {
  const cnt = {};
  for (const t of types) cnt[t.name] = (cnt[t.name] || 0) + 1;
  let best = null;
  for (const t of TYPES) if (cnt[t.name] && (!best || cnt[t.name] > cnt[best.name])) best = t;
  return { t: best, n: cnt[best.name] };
}

// X の投稿画面を開く（投稿はしない。文と URL を入れた状態で開くだけ）
const shareOnX = (text, url) => {
  const intent = 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(url);
  Linking.openURL(intent);
};
const typeText = (t, lang) => (lang === 'en' ? t.en[1] : t.text);

// 診断：言葉は表示のときに選ぶので、ここでは当てはまったタイプと材料だけ返す
function diagnose(st, score) {
  const m = { broke: !!st.broke, early: st.early, score, corr: Math.round(st.corr), sec: st.t0 ? (st.t1 - st.t0) / 1000 : 0 };
  return { t: TYPES.find((x) => x.test(m)), m };
}

function judge(st) {
  if (st.broke) return { score: 0, key: 'broke', ratio: null };
  const ps = st.pts.filter((p) => p.y >= NOTCH);
  const avg = ps.reduce((s, p) => s + Math.abs(p.x) / hw(p.y), 0) / ps.length;
  const end = ps[ps.length - 1];
  const endRel = Math.abs(end.x) / hw(H);
  const score = Math.max(0, Math.min(100, Math.round(100 - avg * 70 - endRel * 50)));
  const l = Math.round(((hw(H) + end.x) / (2 * hw(H))) * 100);
  const key = score >= 95 ? 'god' : score >= 85 ? 'clean' : score >= 65 ? 'ok' : 'uneven';
  return { score, key, ratio: [l, 100 - l] };
}

function halves(st) {
  const crack = st.pts.map((p) => [p.x, p.y]);
  const L = [[-hw(0), 0], ...crack];
  const R = [[hw(0), 0], ...crack];
  if (st.broke === 1) L.push([hw(H), H], [-hw(H), H]);
  else if (st.broke === -1) R.push([-hw(H), H], [hw(H), H]);
  else { L.push([-hw(H), H]); R.push([hw(H), H]); }
  return [L, R];
}

const BODY = [[-hw(0), 0], [hw(0), 0], [hw(H), H], [-hw(H), H]];

// 木の板（木目は割れ目がずれていく向きに傾いている）
function Wood({ id, poly, bias }) {
  const pts = poly.map(([x, y]) => P(x, y)).join(' ');
  const grains = [];
  for (let i = -12; i <= 12; i++) {
    const x0 = i * 5 + (i % 2 ? 1.5 : 0);
    grains.push(
      <Line key={i} x1={CX + x0} y1={PAD} x2={CX + x0 + bias * H} y2={PAD + H}
        stroke="#C49A5E" strokeWidth={i % 3 === 0 ? 1.3 : 0.6} opacity={0.75} />
    );
  }
  return (
    <G>
      <Defs><ClipPath id={id}><Polygon points={pts} /></ClipPath></Defs>
      <Polygon points={pts} fill="#F1D7A6" />
      <G clipPath={`url(#${id})`}>{grains}</G>
      <Polygon points={pts} fill="none" stroke="#B0844A" strokeWidth={1.2} strokeLinejoin="round" />
    </G>
  );
}

export default function App() {
  const [lang, setLang] = useLang();
  const L = T[lang];
  useDocTitle(L.docTitle);
  const stRef = useRef(newStick());
  const drag = useRef(null);
  const anim = useRef(new Animated.Value(0)).current;
  const [, setTick] = useState(0);
  const [result, setResult] = useState(null);
  const [stats, setStats] = useState({ count: 0, best: 0, god: 0, games: 0, bestTotal: 0 });
  const [game, setGame] = useState({ scores: [], types: [] }); // このゲームで割った分
  const [final, setFinal] = useState(null); // 5 膳割り終えたときのまとめ
  const statsRef = useRef(stats);
  statsRef.current = stats;

  useEffect(() => {
    AsyncStorage.getItem(KEY).then((s) => { if (s) setStats({ ...statsRef.current, ...JSON.parse(s) }); }).catch(() => {});
  }, []);

  const scrollRef = useRef(null);
  const finishRef = useRef(null);
  finishRef.current = () => {
    const st = stRef.current;
    st.t1 = Date.now();
    const r = judge(st);
    r.type = diagnose(st, r.score);
    const old = statsRef.current;
    const types = { ...(old.types || {}), [r.type.t.name]: ((old.types || {})[r.type.t.name] || 0) + 1 };
    const next = { count: old.count + 1, best: Math.max(old.best, r.score), god: old.god + (r.score >= 95 ? 1 : 0), types };
    const top = Object.entries(types).sort((a, b) => b[1] - a[1])[0];
    r.top = top[1] >= 2 ? { t: TYPES.find((x) => x.name === top[0]), n: top[1] } : null;
    r.newBest = r.score > old.best && old.count > 0;
    setStats(next);
    AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
    setGame((g) => ({ scores: [...g.scores, r.score], types: [...g.types, r.type.t] }));
    setResult(r);
    setTimeout(() => scrollRef.current && scrollRef.current.scrollToEnd({ animated: true }), 700);
    if (Platform.OS === 'android') Vibration.vibrate(st.broke ? 80 : 25);
    Animated.spring(anim, { toValue: 1, friction: 5, tension: 70, useNativeDriver: Platform.OS !== 'web' }).start();
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: (e) => {
        const st = stRef.current;
        if (st.done) return false;
        const y = e.nativeEvent.locationY - PAD;
        const tip = st.pts[st.pts.length - 1].y;
        return y > tip - 100 && y < tip + 100;
      },
      onPanResponderGrant: (e) => {
        drag.current = { x0: e.nativeEvent.locationX, y0: e.nativeEvent.locationY - PAD, lastFx: e.nativeEvent.locationX };
      },
      onPanResponderMove: (e, g) => {
        const d = drag.current;
        const st = stRef.current;
        if (!d || st.done) return;
        const fx = d.x0 + g.dx;
        const fy = d.y0 + g.dy;
        if (fy > st.pts[st.pts.length - 1].y) {
          extend(st, fy, fx - d.lastFx);
          d.lastFx = fx;
          setTick((t) => t + 1);
          if (st.done) finishRef.current();
        }
      },
      onPanResponderRelease: () => release(),
      onPanResponderTerminate: () => release(),
    })
  ).current;

  function release() {
    drag.current = null;
    const st = stRef.current;
    if (st.done) return;
    if (st.pts[st.pts.length - 1].y >= H * 0.4) {
      snap(st);
      setTick((t) => t + 1);
      finishRef.current();
    }
  }

  function next() {
    // 5 膳割り終えたら、まとめを出す
    if (game.scores.length >= ROUND && !final) {
      const total = game.scores.reduce((a, b) => a + b, 0);
      const old = statsRef.current;
      const ns = { ...old, games: (old.games || 0) + 1, bestTotal: Math.max(old.bestTotal || 0, total) };
      setStats(ns);
      AsyncStorage.setItem(KEY, JSON.stringify(ns)).catch(() => {});
      setFinal({ total, top: topOfGame(game.types), newBest: total > (old.bestTotal || 0) && (old.games || 0) > 0 });
      if (scrollRef.current) scrollRef.current.scrollTo({ y: 0, animated: false });
      return;
    }
    stRef.current = newStick();
    anim.setValue(0);
    setResult(null);
    setTick((t) => t + 1);
    if (scrollRef.current) scrollRef.current.scrollTo({ y: 0, animated: false });
  }

  function again() {
    setGame({ scores: [], types: [] });
    setFinal(null);
    stRef.current = newStick();
    anim.setValue(0);
    setResult(null);
    setTick((t) => t + 1);
  }

  const st = stRef.current;
  const tipY = st.pts[st.pts.length - 1].y;
  const started = tipY > NOTCH;
  const [HL, HR] = st.done ? halves(st) : [null, null];
  const side = (dir) => ({
    transform: [
      { translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [0, dir * 30] }) },
      { rotate: anim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${dir * 7}deg`] }) },
    ],
  });

  return (
    <ScrollView ref={scrollRef} style={s.scroll} contentContainerStyle={s.root} scrollEnabled={!!result || !!final}>
      <StatusBar style="dark" />
      <LangToggle lang={lang} setLang={setLang} />
      <Text style={s.title}>{L.title}</Text>
      <Text style={s.stats}>{L.stats(stats)}</Text>

      {final ? (
        <View style={s.final}>
          <Text style={s.finalTitle}>{L.finalTitle(ROUND)}</Text>
          <Text style={s.finalTotal}>{L.total(final.total)}</Text>
          <Text style={s.resSub}>
            {L.avg(Math.round(final.total / ROUND), game.scores.filter((x) => x >= 95).length, ROUND * 100)}
            {final.newBest ? `　${L.bestTotal}` : ''}
          </Text>
          <View style={s.scoreRow}>
            {game.scores.map((x, i) => (
              <View key={i} style={s.scoreCell}>
                <Text style={s.scoreNo}>{i + 1}</Text>
                <Text style={[s.scoreVal, x >= 95 && { color: '#C8102E' }]}>{x}</Text>
              </View>
            ))}
          </View>
          <View style={s.card}>
            <Text style={s.cardHead}>{L.finalHead(ROUND)}</Text>
            <Text style={s.typeName}>{final.top.t.emoji} {typeName(final.top.t, lang)}</Text>
            <Text style={s.typeText}>{typeText(final.top.t, lang)}</Text>
            <Text style={s.basis}>{L.finalCount(final.top.n, ROUND)}</Text>
          </View>
          <Pressable style={s.shareBtn} onPress={() => shareOnX(L.shareText(final.total, typeName(final.top.t, lang), ROUND), L.shareUrl)}>
            <Text style={s.shareText}>{L.share}</Text>
          </Pressable>
          <Pressable style={s.btn} onPress={again}><Text style={s.btnText}>{L.again(ROUND)}</Text></Pressable>
          <Text style={[s.stats, { marginTop: 10 }]}>{L.record(stats.games || 0, stats.bestTotal || 0)}</Text>
        </View>
      ) : (
      <>
      <Text style={s.round}>{L.round(Math.min(game.scores.length + (result ? 0 : 1), ROUND), ROUND)}</Text>
      <View style={s.area} {...pan.panHandlers}>
        {!st.done && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Svg width={AW} height={AH}>
              <Wood id="body" poly={BODY} bias={st.bias} />
              <Polyline points={st.pts.map((p) => P(p.x, p.y)).join(' ')} fill="none" stroke="#5A3B1A" strokeWidth={started ? 2.4 : 1.6} strokeLinejoin="round" />
              {!started && <Line x1={CX} y1={PAD + NOTCH} x2={CX} y2={PAD + H} stroke="#B0844A" strokeWidth={0.8} strokeDasharray="4,5" />}
            </Svg>
          </View>
        )}
        {st.done && (
          <>
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, side(-1)]}>
              <Svg width={AW} height={AH}><Wood id="left" poly={HL} bias={st.bias} /></Svg>
            </Animated.View>
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, side(1)]}>
              <Svg width={AW} height={AH}><Wood id="right" poly={HR} bias={st.bias} /></Svg>
            </Animated.View>
          </>
        )}
      </View>

      <View style={s.bottom}>
        {!result ? (
          <Text style={s.hint}>
            {started ? L.hintGo : L.hintStart}
            {'\n'}
            <Text style={s.hintSub}>{L.hintSub}</Text>
          </Text>
        ) : (
          <View style={s.res}>
            <Text style={[s.resTitle, result.score >= 95 && { color: '#C8102E' }]}>{L.res[result.key]}</Text>
            <Text style={s.resScore}>{L.score(result.score)}{result.newBest ? L.newBest : ''}</Text>
            <Text style={s.resSub}>{result.ratio ? L.ratio(result.ratio[0], result.ratio[1]) : L.brokeSub}</Text>
            <View style={s.card}>
              <Text style={s.cardHead}>{L.cardHead}</Text>
              <Text style={s.typeName}>{result.type.t.emoji} {typeName(result.type.t, lang)}</Text>
              <Text style={s.typeText}>{typeText(result.type.t, lang)}</Text>
              <Text style={s.basis}>{L.basis(result.type.m)}</Text>
              {result.top && (
                <Text style={s.topLine}>{L.top(stats.count, `${result.top.t.emoji} ${typeName(result.top.t, lang)}`, result.top.n)}</Text>
              )}
            </View>
            <Pressable style={s.btn} onPress={next}>
              <Text style={s.btnText}>{game.scores.length >= ROUND ? L.seeResult : L.next}</Text>
            </Pressable>
          </View>
        )}
      </View>
      </>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#F4ECDF' },
  root: { flexGrow: 1, alignItems: 'center', paddingTop: 52, paddingBottom: 30, userSelect: 'none' },
  card: { marginTop: 12, backgroundColor: '#FFFBF3', borderRadius: 14, borderWidth: 1, borderColor: '#E3D3B8', padding: 14, maxWidth: 340, alignItems: 'center' },
  cardHead: { fontSize: 12, color: '#8A7660' },
  typeName: { fontSize: 20, fontWeight: 'bold', color: '#8B5A2B', marginTop: 4 },
  typeText: { fontSize: 14, color: '#4A3420', lineHeight: 21, marginTop: 6, textAlign: 'center' },
  basis: { fontSize: 11, color: '#8A7660', marginTop: 8 },
  topLine: { fontSize: 12, color: '#4A3420', marginTop: 8, textAlign: 'center' },
  title: { fontSize: 26, fontWeight: 'bold', color: '#4A3420', letterSpacing: 4 },
  stats: { fontSize: 13, color: '#7A6650', marginTop: 4, textAlign: 'center', paddingHorizontal: 16 },
  area: { width: AW, height: AH, marginTop: 8 },
  bottom: { minHeight: 150, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  hint: { fontSize: 16, color: '#4A3420', textAlign: 'center', lineHeight: 26 },
  hintSub: { fontSize: 12, color: '#8A7660' },
  res: { alignItems: 'center' },
  resTitle: { fontSize: 28, fontWeight: 'bold', color: '#4A3420' },
  resScore: { fontSize: 18, color: '#4A3420', marginTop: 2 },
  resSub: { fontSize: 13, color: '#7A6650', marginTop: 2 },
  round: { fontSize: 14, fontWeight: 'bold', color: '#8B5A2B', marginTop: 6 },
  final: { alignItems: 'center', paddingHorizontal: 20, marginTop: 18, width: '100%', maxWidth: 380 },
  finalTitle: { fontSize: 16, color: '#7A6650' },
  finalTotal: { fontSize: 28, fontWeight: 'bold', color: '#4A3420', marginTop: 4 },
  scoreRow: { flexDirection: 'row', marginTop: 12, borderWidth: 1, borderColor: '#E3D3B8', borderRadius: 10, overflow: 'hidden', backgroundColor: '#FFFBF3' },
  scoreCell: { width: 54, alignItems: 'center', paddingVertical: 6, borderRightWidth: 1, borderColor: '#E3D3B8' },
  scoreNo: { fontSize: 11, color: '#8A7660' },
  scoreVal: { fontSize: 18, fontWeight: 'bold', color: '#4A3420' },
  shareBtn: { marginTop: 12, backgroundColor: '#111', borderRadius: 22, paddingVertical: 10, paddingHorizontal: 26 },
  shareText: { color: '#FFF', fontSize: 15, fontWeight: 'bold' },
  btn: { marginTop: 12, backgroundColor: '#8B5A2B', borderRadius: 22, paddingVertical: 11, paddingHorizontal: 36 },
  btnText: { color: '#FFF', fontSize: 16, fontWeight: 'bold' },
});
