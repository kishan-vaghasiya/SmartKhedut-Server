// Texts for the daily-use push notifications, in the five app languages.
// The device language is saved with the user's preferences by the app.

const { SUPPORTED_LANGUAGES, normalizeLanguage } = require('./notificationMessages');

const GREETING = {
  en: (name) => `Good morning${name ? `, ${name}` : ''}`,
  gu: (name) => `સુપ્રભાત${name ? `, ${name}` : ''}`,
  hi: (name) => `सुप्रभात${name ? `, ${name}` : ''}`,
  pa: (name) => `ਸ਼ੁਭ ਸਵੇਰ${name ? `, ${name}` : ''}`,
  mr: (name) => `शुभ प्रभात${name ? `, ${name}` : ''}`,
};

const ADVICE = {
  en: {
    rain: "Rain likely today — don't spray; keep harvested produce covered.",
    wind: 'Strong wind today — avoid spraying, the spray will drift.',
    heat: 'Very hot day — irrigate early morning or evening, avoid midday field work.',
    cold: 'Cold night — protect nurseries and young crops from frost.',
    rain_tomorrow: 'Rain expected tomorrow — finish spraying and harvesting today.',
    maybe_rain: 'Some chance of rain — check the sky before spraying.',
    good: 'Clear weather — a good day for spraying and field work.',
  },
  gu: {
    rain: 'આજે વરસાદની શક્યતા છે — છંટકાવ ન કરો, કાપેલો પાક ઢાંકી રાખો.',
    wind: 'આજે જોરદાર પવન છે — છંટકાવ ટાળો, દવા ઊડી જશે.',
    heat: 'આજે ખૂબ ગરમી છે — સવારે કે સાંજે પિયત આપો, બપોરે ખેતરમાં કામ ટાળો.',
    cold: 'રાત્રે ઠંડી વધુ છે — ધરુ અને નાના પાકને ઠંડીથી બચાવો.',
    rain_tomorrow: 'કાલે વરસાદની શક્યતા છે — છંટકાવ અને કાપણી આજે પતાવી દો.',
    maybe_rain: 'વરસાદની થોડી શક્યતા છે — છંટકાવ પહેલાં આકાશ જોઈ લો.',
    good: 'હવામાન ચોખ્ખું છે — છંટકાવ અને ખેતરના કામ માટે સારો દિવસ.',
  },
  hi: {
    rain: 'आज बारिश की संभावना है — छिड़काव न करें, कटी फसल ढककर रखें।',
    wind: 'आज तेज़ हवा है — छिड़काव से बचें, दवा उड़ जाएगी।',
    heat: 'आज बहुत गर्मी है — सुबह या शाम सिंचाई करें, दोपहर में खेत का काम टालें।',
    cold: 'रात में ठंड ज़्यादा है — नर्सरी और छोटी फसल को पाले से बचाएँ।',
    rain_tomorrow: 'कल बारिश की संभावना है — छिड़काव और कटाई आज ही निपटा लें।',
    maybe_rain: 'बारिश की थोड़ी संभावना है — छिड़काव से पहले आसमान देख लें।',
    good: 'मौसम साफ़ है — छिड़काव और खेत के काम के लिए अच्छा दिन।',
  },
  pa: {
    rain: 'ਅੱਜ ਮੀਂਹ ਦੀ ਸੰਭਾਵਨਾ ਹੈ — ਛਿੜਕਾਅ ਨਾ ਕਰੋ, ਵੱਢੀ ਫ਼ਸਲ ਢੱਕ ਕੇ ਰੱਖੋ।',
    wind: 'ਅੱਜ ਤੇਜ਼ ਹਵਾ ਹੈ — ਛਿੜਕਾਅ ਤੋਂ ਬਚੋ, ਦਵਾਈ ਉੱਡ ਜਾਵੇਗੀ।',
    heat: 'ਅੱਜ ਬਹੁਤ ਗਰਮੀ ਹੈ — ਸਵੇਰੇ ਜਾਂ ਸ਼ਾਮ ਸਿੰਚਾਈ ਕਰੋ, ਦੁਪਹਿਰ ਨੂੰ ਖੇਤ ਦਾ ਕੰਮ ਟਾਲੋ।',
    cold: 'ਰਾਤ ਨੂੰ ਠੰਢ ਜ਼ਿਆਦਾ ਹੈ — ਨਰਸਰੀ ਅਤੇ ਛੋਟੀ ਫ਼ਸਲ ਨੂੰ ਪਾਲੇ ਤੋਂ ਬਚਾਓ।',
    rain_tomorrow: 'ਕੱਲ੍ਹ ਮੀਂਹ ਦੀ ਸੰਭਾਵਨਾ ਹੈ — ਛਿੜਕਾਅ ਅਤੇ ਕਟਾਈ ਅੱਜ ਹੀ ਨਿਪਟਾ ਲਓ।',
    maybe_rain: 'ਮੀਂਹ ਦੀ ਥੋੜ੍ਹੀ ਸੰਭਾਵਨਾ ਹੈ — ਛਿੜਕਾਅ ਤੋਂ ਪਹਿਲਾਂ ਅਸਮਾਨ ਵੇਖ ਲਓ।',
    good: 'ਮੌਸਮ ਸਾਫ਼ ਹੈ — ਛਿੜਕਾਅ ਅਤੇ ਖੇਤ ਦੇ ਕੰਮ ਲਈ ਚੰਗਾ ਦਿਨ।',
  },
  mr: {
    rain: 'आज पावसाची शक्यता आहे — फवारणी करू नका, कापलेले पीक झाकून ठेवा.',
    wind: 'आज जोरदार वारा आहे — फवारणी टाळा, औषध उडून जाईल.',
    heat: 'आज खूप उष्णता आहे — सकाळी किंवा संध्याकाळी पाणी द्या, दुपारी शेतातील काम टाळा.',
    cold: 'रात्री थंडी जास्त आहे — रोपवाटिका आणि लहान पिकांना थंडीपासून वाचवा.',
    rain_tomorrow: 'उद्या पावसाची शक्यता आहे — फवारणी आणि काढणी आजच उरका.',
    maybe_rain: 'पावसाची थोडी शक्यता आहे — फवारणीपूर्वी आकाश पाहून घ्या.',
    good: 'हवामान स्वच्छ आहे — फवारणी आणि शेतीकामासाठी चांगला दिवस.',
  },
};

function getAdvice(code, language) {
  const lang = normalizeLanguage(language);
  return ADVICE[lang][code] || ADVICE[lang].good;
}

function digestGreeting(name, language) {
  return GREETING[normalizeLanguage(language)](name);
}

module.exports = {
  SUPPORTED_LANGUAGES,
  getAdvice,
  digestGreeting,
};
