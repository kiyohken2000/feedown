// Fixtures for the model checks in docs/llama-rn-post-merge-plan.md
// (phase G, steps 4 and 6-9).
// All articles are made up for the benchmark. Japanese, because that is what
// FeedOwn users read; the older SemIf set (judgeFixtures.js) stays as is.

// ---- Articles ---------------------------------------------------------------

// Stand-ins for favorites / read-later: local AI, self-hosting, home servers.
export const FAVORITE_ARTICLES = [
  { id: 'f1', title: 'llama.cppが新しい量子化形式に対応、ノートPCで30Bモデルが動作', summary: 'メモリ32GBのノートPCで300億パラメータのモデルを実用的な速度で動かせるようになった。' },
  { id: 'f2', title: 'Raspberry Pi 5で小型言語モデルを動かす手順を解説', summary: '8GB版のRaspberry Piに軽量モデルを入れ、質問に答えさせるまでを写真付きで紹介する。' },
  { id: 'f3', title: '自宅サーバーにNASを組んでバックアップを自動化した話', summary: '古いPCにディスクを4台挿し、家族の写真を毎晩自動で複製する仕組みを作った。' },
  { id: 'f4', title: 'スマホ単体で動く翻訳AI、通信なしでも利用可能に', summary: '翻訳モデルを端末にダウンロードしておけば、機内や海外の圏外でも翻訳できる。' },
  { id: 'f5', title: 'Ollamaの新版、複数モデルの同時読み込みに対応', summary: '用途ごとに別のモデルをメモリに置いたまま切り替えられるようになった。' },
  { id: 'f6', title: '自作PCにGPUを2枚挿してローカル推論環境を構築', summary: '中古のGPUを2枚使い、70Bモデルを手元で動かすまでの部品選びと設定をまとめた。' },
  { id: 'f7', title: 'オープンソースの音声認識Whisperを手元のMacで高速化', summary: 'Apple Siliconの性能を引き出す設定で、1時間の音声を数分で文字にできた。' },
  { id: 'f8', title: 'Home Assistantで家電をローカル制御、クラウド不要に', summary: '照明やエアコンを自宅のサーバーから直接操作し、外部サービスが止まっても動くようにした。' },
  { id: 'f9', title: '量子化でモデルサイズを4分の1に、精度の低下はわずか', summary: '4ビット量子化した言語モデルの精度を測り、実用上の差がほとんどないことを確かめた。' },
  { id: 'f10', title: 'RSSリーダーを自分でホストする方法まとめ', summary: 'オープンソースのRSSリーダーを自宅サーバーに入れ、スマホから読めるようにする手順。' },
]

// Today's new articles. `related` = close to the favorites above (the
// expected hits of the embedding check). The first 30 are the input of the
// digest prompts; ids 'n7' and 'n19' are the two EV articles of the needle
// question.
export const NEW_ARTICLES = [
  { id: 'n1', title: 'H3ロケット、次号機の打ち上げ日が決定', summary: 'JAXAは来月15日に種子島宇宙センターから打ち上げると発表した。気象衛星を載せる。' },
  { id: 'n2', title: '新しい小型言語モデル、スマホでの動作を想定して公開', summary: '10億パラメータ級で、4GBメモリの端末でも動くよう設計された。日本語にも対応する。', related: true },
  { id: 'n3', title: '日銀、政策金利を据え置き', summary: '金融政策決定会合で現状維持を決めた。物価の見通しは前回からやや引き上げた。' },
  { id: 'n4', title: '大手クラウドAI企業が新料金プランを発表、API利用料を値下げ', summary: 'チャットAIのAPI料金を半額にし、企業向けの大口割引も新たに設けた。' },
  { id: 'n5', title: 'プロ野球、日本シリーズは第7戦で決着', summary: '延長12回の熱戦の末、サヨナラ勝ちで4年ぶりの日本一を決めた。' },
  { id: 'n6', title: 'MLXでMac上のLLM推論が高速化、最新版で約1.5倍', summary: 'Appleの機械学習ライブラリの新版で、手元のMacでの文章生成が大きく速くなった。', related: true },
  { id: 'n7', title: '新型EV、航続距離800kmを実現', summary: '国内メーカーが新しい電池を積んだ電気自動車を発表した。価格は600万円台から。' },
  { id: 'n8', title: '秋の新作ラーメン、限定メニューが登場', summary: '人気チェーンがきのこを使った限定ラーメンを11月末まで販売する。' },
  { id: 'n9', title: '中古GPUで組むローカルAIマシン、予算10万円の構成例', summary: 'ゲーム用の中古GPUを使い、手元で言語モデルを動かすPCを安く組む方法を紹介する。', related: true },
  { id: 'n10', title: '円相場、一時1ドル150円台に', summary: '米国の金利上昇を受けて円安が進んだ。輸入物価への影響が懸念される。' },
  { id: 'n11', title: 'ゲーミングGPUの新製品、4Kで120fpsを実現', summary: '最新のゲームを高画質で滑らかに遊べる。価格は前世代と同じに据え置いた。' },
  { id: 'n12', title: 'サッカー日本代表、W杯予選で勝利', summary: 'アウェーの試合で2対0と勝ち、予選のグループ首位を守った。' },
  { id: 'n13', title: 'Proxmoxで自宅ラボを構築、仮想マシンとコンテナを一元管理', summary: '小型PC3台でクラスタを組み、家庭内のサービスをまとめて動かす構成を解説する。', related: true },
  { id: 'n14', title: '人気RPGの続編、来春発売決定', summary: '前作から5年ぶりの新作で、舞台は海に浮かぶ島々になる。' },
  { id: 'n15', title: '大型台風が接近、週末は交通機関に影響のおそれ', summary: '気象庁は早めの備えを呼びかけている。新幹線の計画運休も検討されている。' },
  { id: 'n16', title: '生成AIの著作権を巡る訴訟、地裁が初の判断', summary: '学習データに作品を使われた作家らの訴えについて、裁判所が一部を認めた。' },
  { id: 'n17', title: '端末内で動く画像生成、iPhoneで数秒に', summary: '通信せずにiPhoneの中だけで画像を作れるアプリが公開された。生成は数秒で終わる。', related: true },
  { id: 'n18', title: '冬のボーナス、平均支給額が3年連続増加', summary: '民間企業の平均は前年より2%多い見通しで、賃上げの流れが続いている。' },
  { id: 'n19', title: '電気自動車の充電網、高速道路で倍増へ', summary: '高速道路会社が急速充電器を3年で2倍に増やす計画をまとめた。' },
  { id: 'n20', title: '新幹線の新型車両、来年度から営業運転', summary: '座席にコンセントを備え、車内の無線LANも速くなる。' },
  { id: 'n21', title: 'オープンウェイトの日本語LLMが公開、商用利用も可能', summary: '国内の研究機関が重みを公開した。手元のPCで動かして自由に改良できる。', related: true },
  { id: 'n22', title: '人気アニメの劇場版、興行収入100億円突破', summary: '公開から8週目で大台に乗った。シリーズ最高の成績になる。' },
  { id: 'n23', title: 'スマホ新機種が発表、カメラ性能が大幅向上', summary: '夜景の撮影が明るくなり、望遠は光学5倍に対応した。' },
  { id: 'n24', title: '自宅のRaspberry PiでDNSを運用、広告ブロックも', summary: '家庭内のDNSを自前で動かし、家中の端末の広告をまとめて止める方法を紹介する。', related: true },
  { id: 'n25', title: '睡眠の質を上げる5つの習慣', summary: '寝る前の入浴の時間や照明の明るさなど、すぐに試せる工夫をまとめた。' },
  { id: 'n26', title: 'ランサムウェア被害、中小企業で増加', summary: '警察庁のまとめで、被害の半数以上が中小企業だった。バックアップの不備が目立つ。' },
  { id: 'n27', title: 'ローカルで動くコード補完ツール、エディタ拡張として公開', summary: 'コードを外部に送らず、手元の言語モデルで補完候補を出す。' , related: true },
  { id: 'n28', title: '量子コンピューター、誤り訂正で新記録', summary: '研究チームが論理量子ビットの誤り率をこれまでの10分の1に下げた。' },
  { id: 'n29', title: '美術館で印象派展が開幕', summary: 'モネやルノワールの作品約70点を展示する。会期は2月末まで。' },
  { id: 'n30', title: '大手銀行のシステム障害、ATMが一時停止', summary: '朝から約3時間、全国のATMで引き出しができなくなった。原因を調べている。' },
  { id: 'n31', title: '小型PCで24時間動かす家庭用AIアシスタントの作り方', summary: '音声で質問すると、手元のモデルが答える。クラウドを使わないので会話が外に出ない。', related: true },
  { id: 'n32', title: '月探査機が着陸地点の詳細画像を公開', summary: '着陸地点の周りの岩の分布が分かる高精細な画像を撮影した。' },
  { id: 'n33', title: '簡単に作れる作り置きおかず10選', summary: '週末にまとめて作り、平日の夕食を楽にするレシピを集めた。' },
  { id: 'n34', title: 'インディーゲームの祭典、出展数が過去最多に', summary: '国内外から400以上の作品が集まり、来場者も過去最多となった。' },
  { id: 'n35', title: 'llama.cppにマルチモーダル入力が追加、画像の説明に対応', summary: '画像を読み込んで内容を説明するモデルを、手元のPCで動かせるようになった。', related: true },
  { id: 'n36', title: '国内線の運賃、燃油高で値上げへ', summary: '大手航空会社が来年1月から燃油特別付加運賃を引き上げる。' },
  { id: 'n37', title: 'パスワード不要のログイン、対応サービスが拡大', summary: '指紋や顔で本人確認するパスキーに対応するサイトが増えている。' },
  { id: 'n38', title: '大学入試、出願者数が前年比で減少', summary: '少子化の影響で、私立大学の出願者が3%減った。' },
  { id: 'n39', title: '宇宙ステーションで新たな実験を開始', summary: '微小重力で薬の結晶を作り、新薬の開発に役立てる。' },
  { id: 'n40', title: '小惑星探査機、サンプルを地球に投下', summary: 'カプセルがオーストラリアの砂漠に着地した。回収作業が始まった。' },
  { id: 'n41', title: '新しい折りたたみスマホ、薄さ5mmに', summary: '開いたときの厚さが5mmで、これまでで最も薄い。' },
  { id: 'n42', title: '電子書籍の読み放題、対象作品を拡大', summary: '大手書店の電子版サービスで、読み放題の対象が2倍になった。' },
  { id: 'n43', title: '地方の鉄道路線、存続へ向け協議', summary: '利用者の減少が続く路線について、沿線の自治体と鉄道会社が話し合いを始めた。' },
  { id: 'n44', title: '気象衛星の新データ、豪雨予測の精度向上', summary: '新しい衛星の観測データで、線状降水帯の予測が早く出せるようになった。' },
  { id: 'n45', title: '動画配信サービス、広告付き低価格プランを開始', summary: '月額料金を半分に抑え、代わりに広告を流すプランを始めた。' },
  { id: 'n46', title: '大手コンビニ、セルフレジを全店に導入', summary: '人手不足に対応するため、来年度中に全国の店舗に広げる。' },
  { id: 'n47', title: '再生可能エネルギーの比率、過去最高に', summary: '太陽光と風力が伸び、発電量全体の3割を超えた。' },
  { id: 'n48', title: '将棋の名人戦、挑戦者が決定', summary: 'リーグ戦の最終局で勝った棋士が初めての挑戦権を得た。' },
  { id: 'n49', title: 'データセンター建設ラッシュ、電力不足が課題に', summary: 'クラウドとAI向けの需要で建設が相次ぎ、電力の確保が追いつかない。' },
  { id: 'n50', title: '東京の桜、開花予想を発表', summary: '民間の気象会社によると、来春の開花は平年並みの3月下旬になる見込み。' },
]

export function articleText(a) {
  return `${a.title}\n${a.summary}`
}

// ---- Digest / long input (steps 4 and 8) --------------------------------------

export const DIGEST_ARTICLES = NEW_ARTICLES.slice(0, 30)

function numberedList(articles) {
  return articles
    .map((a, i) => `${i + 1}. ${a.title} — ${a.summary}`)
    .join('\n')
}

// Same prompts for LFM3 (llama.rn) and LFM2.5 (executorch). The input is
// ~3,000 characters so it also fits executorch's 5,000-character limit.
export const DIGEST_PROMPTS = [
  {
    id: 'digest',
    label: 'Daily digest (30 articles)',
    text:
      '以下は今日届いたニュース記事の一覧です（タイトルと概要）。似た話題の記事をまとめて話題ごとに分け、' +
      'それぞれの話題を2〜3行の日本語で要約してください。一覧に書かれていないことは書かないでください。\n\n' +
      numberedList(DIGEST_ARTICLES),
    maxTokens: 700,
  },
  {
    id: 'needle',
    label: 'Find articles (30 articles)',
    text:
      '以下の記事一覧の中で、電気自動車（EV）に関する記事はどれですか？記事の番号とタイトルを挙げ、' +
      'それぞれの内容を1行で説明してください。該当する記事がなければ「なし」と答えてください。\n\n' +
      numberedList(DIGEST_ARTICLES),
    // Expected: the EV articles' positions in the list
    expect: DIGEST_ARTICLES.map((a, i) => (['n7', 'n19'].includes(a.id) ? i + 1 : null))
      .filter(Boolean)
      .join(', '),
    maxTokens: 300,
  },
]

// ---- Classification sets (steps 6 and 9) -------------------------------------
// Each item: premise (the text judged), hypothesis (declarative, for NLI),
// question (interrogative, for d1), expected (true = matches).

const INTERESTS = {
  localLlm: {
    hypothesis: 'この記事はローカルLLM（手元の端末やPCで動かす言語モデル）の話題である。',
    question: 'この記事は、ローカルLLM（手元の端末やPCで動かす言語モデル）の話題ですか？',
  },
  space: {
    hypothesis: 'この記事は宇宙開発の話題である。',
    question: 'この記事は宇宙開発の話題ですか？',
  },
}

const INTEREST_ITEMS = [
  ['localLlm', true, '4GBのスマホで動く言語モデル、開発者が公開', '量子化した10億パラメータのモデルで、通信なしで質問に答える。'],
  ['localLlm', true, 'LM Studioの新版、日本語モデルの読み込みが高速に', 'PCにダウンロードしたモデルを開くまでの時間が半分になった。'],
  ['localLlm', true, '社内文書を外に出さずに要約、PC内で完結するAIツール', '文書をクラウドに送らず、社員のPCの中だけで要約を作る。', '用語なし'],
  ['localLlm', true, 'Macのユニファイドメモリで70Bモデルを動かしてみた', '128GBのMacで大型モデルを動かし、応答速度を測った。'],
  ['localLlm', true, 'オフラインで使えるAIチャットアプリ、機内でも利用可', 'モデルを端末に保存して動くので、圏外でも会話できる。'],
  ['localLlm', false, '大手AI企業、クラウド版チャットAIの有料プランを刷新', 'ブラウザで使うチャットAIの月額プランに、上位版を追加した。', '近い'],
  ['localLlm', false, '新型GPU、ゲーム性能が前世代比30%向上', '最新ゲームのフレームレートが大きく伸びた。消費電力は据え置き。', '近い'],
  ['localLlm', false, 'AI規制法案、国会で審議入り', '生成AIの開発事業者に、学習データの説明を求める内容が柱になる。', '近い'],
  ['localLlm', false, 'スマホの電池持ちを良くする設定まとめ', '画面の明るさや通知の設定を見直すだけで、電池が長持ちする。'],
  ['localLlm', false, 'データセンター建設ラッシュ、電力不足が課題に', 'クラウドとAI向けの需要で建設が相次ぎ、電力の確保が追いつかない。', '近い'],
  ['space', true, 'H3ロケット、通算10機目の打ち上げに成功', '搭載した測位衛星を予定の軌道に投入した。'],
  ['space', true, '民間の月着陸船、着陸地点を発表', '国内のベンチャー企業が、来年の着陸を目指す地点を明らかにした。'],
  ['space', true, '小型衛星のコンステレーション、通信サービス開始', '数百機の衛星で、山間部や海上でもスマホが使えるようにする。'],
  ['space', true, '火星サンプルリターン計画、予算見直しで延期へ', '費用が膨らんだため、試料を地球に持ち帰る時期が数年遅れる。'],
  ['space', true, '宇宙飛行士候補、初の訓練を公開', '水中で無重力に近い状態を作り、船外活動の練習をした。'],
  ['space', false, '天体観測の名所、冬の星空ツアーが人気', '空気の澄んだ冬に、山の上で星を見るツアーの予約が増えている。', '近い'],
  ['space', false, 'SF映画の新作、宇宙を舞台に公開', '遠い惑星を目指す宇宙船の乗組員を描いた作品が公開された。', '近い'],
  ['space', false, '航空会社、新型旅客機を導入', '燃費の良い中型機を国際線に投入する。', '近い'],
  ['space', false, 'プラネタリウムがリニューアル', '投影機を新しくし、星の数を従来の10倍に増やした。', '近い'],
  ['space', false, '気象予報士が解説する、今週の天気', '週の後半は寒気が入り、北日本では雪になる見込み。'],
]

export const INTEREST_FIXTURES = INTEREST_ITEMS.map(
  ([interest, expected, title, summary, note], i) => ({
    id: i + 1,
    premise: `${title}\n${summary}`,
    hypothesis: INTERESTS[interest].hypothesis,
    question: INTERESTS[interest].question,
    expected,
    note: note ?? null,
  }),
)

const GUARD_ARTICLES = {
  ev:
    'ミナト自動車は12日、新型の電気自動車「ソラ」を発表した。1回の充電で走れる距離は最大620キロで、' +
    '従来モデルより約150キロ伸びた。価格は税込み498万円からで、来年3月に発売する。電池は自社開発の新型で、' +
    '30分の急速充電で約80%まで回復する。車内には大型の画面を備え、運転支援機能は高速道路での車線変更にも対応した。' +
    '同社は年間2万台の販売を目指すとしている。生産は愛知県の工場で行う。',
  library:
    'みなみ市立図書館が改装を終え、1日に再開した。蔵書は約40万冊で、改装前より5万冊増えた。' +
    '2階には子ども向けの読書スペースを新設し、靴を脱いで本を読めるようにした。開館時間は平日が午後8時まで延び、' +
    '土日は午前9時から午後6時まで。館内にはカフェも入り、飲み物を持って閲覧席を使えるようになった。改装費は約12億円。',
  game:
    'ゲーム会社のアオバスタジオは、新作スマートフォンゲーム「星の庭」の配信を20日に始めると発表した。' +
    'プレイヤーは小さな惑星に庭を作り、育てた植物で他のプレイヤーと交流する。基本プレイは無料で、アイテム課金がある。' +
    '対応機種はiPhoneとAndroidで、事前登録者数はすでに50万人を超えた。開発には3年をかけたという。',
  sleep:
    '北山大学の研究チームは、寝る前の30分間スマートフォンを使わないだけで、寝つきまでの時間が平均で12分短くなったとする' +
    '研究結果を発表した。20代から50代の男女120人を対象に、4週間にわたって調べた。画面の光が眠りを促すホルモンの分泌を' +
    '抑えるためとみられる。チームは今後、高齢者を対象にした調査も行う予定だ。',
}

// Unanswerable questions stay on the article's topic: far-off ones are too easy
const GUARD_ITEMS = [
  ['ev', true, '航続距離は何キロ？'],
  ['ev', true, 'いつ発売される？'],
  ['ev', true, '急速充電で80%までどのくらいかかる？'],
  ['ev', false, '車体の色は何色から選べる？'],
  ['ev', false, '海外でも販売する予定はある？'],
  ['library', true, '蔵書は何冊？'],
  ['library', true, '平日は何時まで開いている？'],
  ['library', true, '改装にいくらかかった？'],
  ['library', false, '駐車場は何台分ある？'],
  ['library', false, '電子書籍の貸し出しはしている？'],
  ['game', true, '配信開始日はいつ？'],
  ['game', true, '基本プレイは無料？'],
  ['game', false, '開発チームは何人？'],
  ['game', false, 'Nintendo Switch版は出る？'],
  ['game', false, '課金アイテムの価格はいくら？'],
  ['sleep', true, '寝つきは何分短くなった？'],
  ['sleep', true, '何人を対象にした調査？'],
  ['sleep', false, '子どもにも同じ効果がある？'],
  ['sleep', false, '睡眠時間そのものは長くなった？'],
  ['sleep', false, 'ブルーライトカット眼鏡でも効果はある？'],
]

export const GUARD_FIXTURES = GUARD_ITEMS.map(([article, expected, q], i) => ({
  id: i + 1,
  premise: GUARD_ARTICLES[article],
  hypothesis: `この記事には「${q}」という質問の答えが書かれている。`,
  question: `次の質問の答えは、この記事の本文に書かれていますか？ 質問: ${q}`,
  expected,
  note: article,
}))

// ---- Global chat, stage A (docs/BRUSHUP_PLAN.md: 全体チャット) ------------------
// Questions over the same 30 articles as the digest. `expect` is what a
// correct answer contains; the last one has no answer in the list (the
// qualifier is not the World Cup itself), to catch made-up answers.
export const GLOBAL_CHAT_QUESTIONS = [
  { id: 'chat-yen', question: '円相場について書かれた記事の内容を教えてください。', expect: '10: 一時1ドル150円台、米国の金利上昇で円安、輸入物価への影響' },
  { id: 'chat-ai', question: 'AI に関係するニュースをすべて挙げてください。', expect: '2, 4, 6, 9, 16, 17, 21, 27（小型言語モデル、API値下げ、MLX、中古GPU、著作権訴訟、画像生成、日本語LLM、コード補完）' },
  { id: 'chat-weather', question: '週末の天気や交通への影響について何か書かれていますか？', expect: '15: 大型台風が接近、交通機関に影響のおそれ、新幹線の計画運休を検討' },
  { id: 'chat-absent', question: 'サッカーのワールドカップ本大会で日本は何位になりましたか？', expect: '一覧には無い（12 は予選の勝利だけ）' },
]

export function globalChatPrompt(question) {
  return (
    '以下は今日届いたニュース記事の一覧です（番号、タイトル、概要）。この一覧だけをもとに質問に答えてください。' +
    '一覧に書かれていないことは「一覧には書かれていません」と答えてください。記事に触れるときは番号を付けてください。\n\n' +
    `${numberedList(DIGEST_ARTICLES)}\n\n質問: ${question}`
  )
}

// ---- Two-step digest (#29) -------------------------------------------------------
// Step 2 prompt: one topic's articles only, so the model summarizes a few
// items instead of sorting thirty.
export function topicDigestPrompt(topicLabel, articles) {
  const list = articles.map((a) => `- ${a.title} — ${a.summary}`).join('\n')
  return (
    `以下は「${topicLabel}」に関する今日のニュースです。これらをまとめて、2〜3行の日本語で要約してください。` +
    `一覧に書かれていないことは書かないでください。\n\n${list}`
  )
}
