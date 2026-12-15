/* إعدادات اللعبة الأصلية (نفس config_default.json في نسخة Unity). اللوحة بتكمّل بيها أي مفتاح ناقص. */
window.OSTORA_DEF = {
 "version": 1,
 "ads": {
  "enabled": true,
  "rewarded": true,
  "dailyCap": 10,
  "limits": {
   "energy": 3,
   "heal": 2,
   "lucky": 1,
   "double": 5,
   "retry": 3
  },
  "energyGain": 40,
  "interstitialEvery": 3,
  "interstitial": true,
  "test": true,
  "unitRewarded": "ca-app-pub-2701243973497317/1269171328",
  "unitInterstitial": "ca-app-pub-2701243973497317/6859720999"
 },
 "store": {
  "enabled": true
 },
 "versus": {
  "enabled": true,
  "online": true
 },
 "net": {
  "signalUrl": "",
  "turnUrl": "",
  "turnUser": "",
  "turnPass": ""
 },
 "career": {
  "energyRegen": 48,
  "xpMult": 1,
  "injuryMult": 1,
  "wageMult": 1,
  "fameMult": 1,
  "offerMult": 1,
  "coachStrictness": 1
 },
 "events": [],
 "broadcast": [],
 "gifts": [],
 "products": [
  {
   "id": "starter",
   "name": "عرض البداية",
   "desc": "150 دهب و50 ألف وجزمة دهبي",
   "price": "0.99$",
   "once": true,
   "grant": {
    "gold": 150,
    "money": 50000,
    "boots": "gold"
   },
   "tag": "مرة واحدة"
  },
  {
   "id": "gold_s",
   "name": "كيس دهب",
   "desc": "100 دهب",
   "price": "0.99$",
   "grant": {
    "gold": 100
   }
  },
  {
   "id": "gold_m",
   "name": "صندوق دهب",
   "desc": "550 دهب",
   "price": "4.99$",
   "grant": {
    "gold": 550
   },
   "tag": "+10%"
  },
  {
   "id": "gold_l",
   "name": "خزنة دهب",
   "desc": "1200 دهب",
   "price": "9.99$",
   "grant": {
    "gold": 1200
   },
   "tag": "الأكثر طلبًا"
  },
  {
   "id": "gold_xl",
   "name": "كنز الأساطير",
   "desc": "2600 دهب",
   "price": "19.99$",
   "grant": {
    "gold": 2600
   },
   "tag": "+30%"
  },
  {
   "id": "noads",
   "name": "إلغاء الإعلانات",
   "desc": "من غير إعلانات بين الماتشات للأبد، والمكافآت بتفضل متاحة",
   "price": "2.99$",
   "once": true,
   "grant": {
    "noAds": true
   }
  },
  {
   "id": "pass",
   "name": "الموسم الذهبي",
   "desc": "افتح مسار الجوايز الذهبي للموسم الحالي",
   "price": "4.99$",
   "grant": {
    "pass": true
   }
  }
 ],
 "goldItems": [
  {
   "id": "energy",
   "name": "ملء الطاقة",
   "desc": "طاقتك ترجع 100%",
   "cost": 15,
   "icon": "⚡"
  },
  {
   "id": "heal",
   "name": "علاج فوري",
   "desc": "ترجع من الإصابة حالًا",
   "cost": 25,
   "icon": "🩹"
  },
  {
   "id": "boost",
   "name": "خبرة مضاعفة",
   "desc": "تطورك ×2 لمدة 5 أسابيع",
   "cost": 40,
   "icon": "🚀"
  },
  {
   "id": "cash",
   "name": "شنطة فلوس",
   "desc": "+60 ألف",
   "cost": 20,
   "icon": "💰"
  },
  {
   "id": "coach",
   "name": "قعدة مع المدرب",
   "desc": "+12 ثقة المدرب",
   "cost": 30,
   "icon": "🤝"
  }
 ],
 "boots": [
  {
   "id": "basic",
   "name": "كلاسيك",
   "color": "#222222",
   "cost": 0
  },
  {
   "id": "white",
   "name": "أبيض ناصع",
   "color": "#f1f1f1",
   "cost": 20
  },
  {
   "id": "neon",
   "name": "نيون",
   "color": "#c6ff00",
   "cost": 35
  },
  {
   "id": "fire",
   "name": "نار",
   "color": "#ff4d00",
   "cost": 50
  },
  {
   "id": "sky",
   "name": "سما",
   "color": "#38bdf8",
   "cost": 50
  },
  {
   "id": "gold",
   "name": "دهبي",
   "color": "#f5c518",
   "cost": 120
  }
 ],
 "celebs": [
  {
   "id": "arms",
   "name": "إيدين مفتوحة",
   "cost": 0
  },
  {
   "id": "slide",
   "name": "زحلقة على الركب",
   "cost": 30
  },
  {
   "id": "jump",
   "name": "نطة في الهوا",
   "cost": 30
  },
  {
   "id": "salute",
   "name": "تحية للجمهور",
   "cost": 45
  },
  {
   "id": "joy",
   "name": "فرحة بإيدين مفرودة",
   "cost": 35
  },
  {
   "id": "twist",
   "name": "نطة ولفّة",
   "cost": 40
  },
  {
   "id": "plane",
   "name": "الطيارة",
   "cost": 50
  }
 ],
 "daily": [
  {
   "gold": 10
  },
  {
   "money": 20000
  },
  {
   "gold": 15
  },
  {
   "energy": true
  },
  {
   "gold": 25
  },
  {
   "money": 50000
  },
  {
   "gold": 50
  }
 ],
 "missions": [
  {
   "id": "play",
   "text": "العب ماتش",
   "need": 1,
   "gold": 5
  },
  {
   "id": "train",
   "text": "اتدرب مرتين",
   "need": 2,
   "gold": 6
  },
  {
   "id": "goal",
   "text": "سجّل هدف",
   "need": 1,
   "gold": 8
  },
  {
   "id": "assist",
   "text": "اعمل أسيست",
   "need": 1,
   "gold": 8
  },
  {
   "id": "rate7",
   "text": "خد تقييم 7 أو أكتر",
   "need": 1,
   "gold": 8
  },
  {
   "id": "perfect",
   "text": "خلّص تمرين بنتيجة ممتازة",
   "need": 1,
   "gold": 6
  },
  {
   "id": "press",
   "text": "رد في مؤتمر صحفي",
   "need": 1,
   "gold": 4
  }
 ],
 "boards": [
  {
   "text": "أسطورة الملاعب",
   "color": "#ffd84a",
   "image": "",
   "enabled": true,
   "bg": ""
  },
  {
   "text": "من الحواري لقمة المجد",
   "color": "#ffffff",
   "image": "",
   "enabled": true,
   "bg": ""
  },
  {
   "text": "LEGEND OF THE PITCH",
   "color": "#66ccff",
   "image": "",
   "enabled": true,
   "bg": ""
  }
 ],
 "boardSpeed": 0.4,
 "arena": {
  "enabled": true,
  "challenge": ""
 }
};
window.OSTORA_PROJECT = 'ostoret-almalaeb';
