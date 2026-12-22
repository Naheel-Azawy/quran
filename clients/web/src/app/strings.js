import { storage } from "../lib/native-bridge.js";
import { toArabicDigits } from "../lib/text-utils.js";

// ---------- dictionaries ----------
//
// Flat, dot-namespaced keys rather than nested objects -- keeps t() a
// one-line lookup and makes "is this key translated in both languages"
// a trivial visual diff between the two objects below.
//
// IMPORTANT: every key here -- both the dynamic JS strings and the
// "STATIC HTML TEXT" section -- has been verified against the app's
// actual source (index.html included), so these are exact matches for
// what was already shown, not translations-by-guess. If index.html
// changes later, keep this file's `ar` values and index.html's
// data-i18n-tagged elements in sync with each other by hand.
export const STRINGS = {
    ar: {
        // ---- app.js ----
        "app.loading":        "تحميل...",
        "app.buildingIndex":  "تجهيز الفهرس...",

        // ---- audio.js ----
        "audio.nowPlaying.idle": "لم يبدأ التشغيل",
        "audio.action.pause":    "إيقاف مؤقت",
        "audio.action.play":     "تشغيل",

        // reciter names, shared by both audio servers' reader lists
        "reciter.ajamy":              "أحمد بن علي العجمي",
        "reciter.alafasy":            "مشاري راشد العفاسي",
        "reciter.abdulbasitmurattal": "عبد الباسط عبد الصمد (مرتل)",
        "reciter.abdurrahmaansudais": "عبد الرحمن السديس",
        "reciter.husary":             "محمود خليل الحصري",
        "reciter.minshawi":           "محمد صديق المنشاوي",
        "reciter.hudhaify":           "علي بن عبد الرحمن الحذيفي",
        "reciter.shaatree":           "أبو بكر الشاطري",
        "reciter.mahermuaiqly":       "ماهر المعيقلي",

        // ---- tafsir.js ----
        "tafsir.error.noServer":     "لم يتم اختيار خادم للتفسير.",
        "tafsir.error.fetchFailed":  "تعذر جلب التفسير ({status}).",
        "tafsir.error.network":     "تعذر الاتصال بالخادم. تحقق من اتصالك بالإنترنت.",
        "tafsir.ayaOnly":            "الآية فقط",
        "tafsir.chooseEdition":      "اختر إصدارًا",
        "tafsir.loading":            "جارٍ التحميل...",
        "tafsir.error.consentDenied": "لم تتم الموافقة على الاتصال بالخادم، لذا تعذر عرض التفسير.",
        "tafsir.failover.message": "تعذر الحصول على البيانات من الخادم «{server}». هل تريد تجربة الخادم التالي؟",
        "tafsir.failover.no":       "لا",
        "tafsir.failover.yes":      "جرّب هذا الخادم",
        "tafsir.failover.remember": "جرّب، ولا تسأل مجددًا",
        "tafsir.books.link":        "إدارة الكتب المحمّلة",
        "tafsir.books.title":       "كتب التفسير",
        "tafsir.books.filter":      "ابحث عن تفسير أو لغة…",
        "tafsir.books.summary":     "{count} من الكتب على هذا الجهاز ({size})",
        "tafsir.books.downloaded":  "المحمّلة",
        "tafsir.books.badge":       "محمّل",
        "tafsir.books.hint":        "يُحمَّل كل كتاب كاملًا (114 ملفًا)، وقد يبلغ حجم بعضها عشرات الميغابايتات. تُستخدم النسخ المحمّلة دون اتصال بالإنترنت.",
        "tafsir.offline.stored":    "محمّل ({size})",
        "tafsir.offline.partial":   "غير مكتمل ({size})",
        "tafsir.offline.progress":  "{done} من {total}",
        "tafsir.offline.queued":    "في الانتظار",
        "tafsir.offline.download":  "تحميل",
        "tafsir.offline.resume":    "استئناف",
        "tafsir.offline.delete":    "حذف",
        "tafsir.offline.deleteConfirm": "هل تريد حذف النسخة المحمّلة من هذا الكتاب؟",
        "tafsir.offline.failed":    "توقف التحميل: {reason}",
        "tafsir.offline.error.disk": "تعذرت الكتابة في مساحة التخزين.",
        "tafsir.empty":              "لا يوجد تفسير لهذه الآية في هذا الإصدار.",
        "tafsir.editionsLoading":    "جارٍ تحميل قائمة الإصدارات...",
        "tafsir.editionsFailed":     "تعذر تحميل قائمة الإصدارات.",
        "tafsir.recentlyUsed":       "المستخدم مؤخرًا",
        "tafsir.noResults":          "لا توجد نتائج.",

        // ---- consent.js ----
        "consent.message.audio":  "لتشغيل الصوت، يحتاج التطبيق إلى الاتصال بالخادم التالي. هل توافق على ذلك؟",
        "consent.message.tafsir": "لعرض التفسير/الترجمة، يحتاج التطبيق إلى الاتصال بالخادم التالي. هل توافق على ذلك؟",

        // ---- navigation.js ----
        "navigation.noResults":               "لا توجد نتائج",
        "navigation.searchResultsTruncated":  "أول {shown} من {total} نتيجة",
        "navigation.searchResultsCount":      "{count} نتيجة",
        "navigation.ayaCount":                "{count} آية",
        "navigation.juzu":                    "الجزء {n}",
        "navigation.pageNumber":              "صفحة {page}",

        // ============ STATIC HTML TEXT ============
        // Verified against the real index.html -- these are the exact
        // Arabic strings already in the markup, now also reachable via
        // data-i18n (see applyTranslations() below) rather than only
        // living in the HTML.
        "app.title":       "القرآن الكريم",
        "nav.prevPage":    "الصفحة السابقة",
        "nav.nextPage":    "الصفحة التالية",
        "menu.title":      "القائمة",
        "consent.title":   "الاتصال بخادم خارجي",
        "consent.no":      "لا",
        "consent.yes":     "نعم",
        "consent.remember": "نعم، وتذكر",
        "common.close":    "إغلاق",
        "common.back":     "رجوع",
        "common.cancel":   "إلغاء",
        "common.add":      "إضافة",
        "menu.suras":      "الفهرس",
        "menu.page":       "الانتقال إلى صفحة",
        "menu.search":     "بحث",
        "menu.audio":      "الاستماع",
        "audio.stop":      "إيقاف",
        "menu.tafsir":     "التفسير والترجمة",
        "menu.settings":   "الإعدادات",
        "suras.filterPlaceholder": "ابحث عن سورة أو جزء…",
        "suras.ariaLabel":         "السور والأجزاء",
        "page.label":      "رقم الصفحة (١ - ٦٠٤)",
        "page.ariaLabel":  "اذهب إلى صفحة",
        "page.go":         "اذهب",
        "search.placeholder": "ابحث في القرآن…",
        "settings.theme":  "المظهر",
        "theme.black":     "أسود",
        "theme.white":     "أبيض",
        "theme.yellow":    "أصفر",
        "settings.font":   "الخط",
        "settings.hideDiacritics": "إخفاء التشكيل",
        "settings.server": "الخادم",
        "audio.error.network":      "تعذر الاتصال بخادم التلاوة. تحقق من اتصالك بالإنترنت.",
        "audio.error.http":         "تعذر جلب التلاوة ({status}).",
        "audio.error.response":     "ردّ خادم التلاوة غير مفهوم.",
        "audio.error.timings":      "بيانات توقيت الآيات غير صالحة لهذه السورة.",
        "audio.error.play":         "تعذر تشغيل التلاوة.",
        "audio.error.consentDenied": "لم تتم الموافقة على الاتصال بالخادم، لذا توقف التحميل.",
        "audio.downloads.link":     "إدارة التلاوات المحمّلة",
        "audio.downloads.title":    "التلاوات المحمّلة",
        "audio.downloads.hint":     "تُحمَّل السور كاملة من mp3quran.net، وقد يبلغ حجم السورة الواحدة عشرات الميغابايتات. تعمل السور المحمّلة دون اتصال بالإنترنت عند اختيار هذا المصدر. يتوقف الإلغاء بعد انتهاء الملف الجاري.",
        "audio.downloads.summary":  "حجم التلاوات على هذا الجهاز: {size}",
        "audio.downloads.count":    "{count} من {total} سورة",
        "audio.downloads.progress": "{done} من {total}",
        "audio.downloads.working":  "جارٍ التحميل…",
        "audio.downloads.all":      "تحميل الكل",
        "audio.downloads.download": "تحميل",
        "audio.downloads.delete":   "حذف",
        "audio.downloads.deleteAll": "حذف الكل",
        "audio.downloads.suras":    "السور",
        "audio.downloads.hideSuras": "إخفاء",
        "audio.downloads.deleteConfirm": "هل تريد حذف النسخة المحمّلة من هذه السورة؟",
        "audio.downloads.deleteAllConfirm": "هل تريد حذف جميع السور المحمّلة لهذا القارئ؟",
        "audio.downloads.failed":   "توقف التحميل: {reason}",
        "audio.downloads.error.disk":   "تعذرت الكتابة في مساحة التخزين.",
        "audio.downloads.error.verify": "الملف المحمّل لا يطابق المتوقع، فلم يُحفظ.",
        "audio.loading":            "جارٍ تحميل التلاوة…",
        "audio.downloads.activity": "تحميل التلاوات: {done} من {total}",
        "tafsir.offline.activity":  "تحميل {name}: {done} من {total}",
        "audio.reader":    "القارئ",
        "audio.autoAdvance": "الانتقال التلقائي للآية التالية",
        "aya.prev":        "الآية السابقة",
        "aya.next":        "الآية التالية",
        "tafsir.addServer":         "إضافة خادم مخصص",
        "tafsir.serverNameLabel":   "اسم الخادم (اختياري)",
        "tafsir.serverNamePlaceholder": "مثال: خادمي الخاص",
        "tafsir.serverUrlLabel":    "رابط الخادم",
        "tafsir.customServerNote": "هذا خادم مخصص",
        "tafsir.removeServer":     "حذف الخادم",
        "tafsir.editionLabel":     "الإصدار الافتراضي (تفسير / ترجمة)",
        "tafsir.serverLabel":      "الخادم الافتراضي",
        "tafsir.hint": "سيُطلب منك تأكيد الاتصال بالخادم قبل أول طلب لعرض التفسير.",
        "tafsir.editionFilterPlaceholder": "ابحث عن تفسير أو لغة…",
        "tafsir.editionsAriaLabel":        "الإصدارات",
        "tafsir.settingsButton":   "إعدادات التفسير",
        "aya.playFromHere": "تشغيل من هنا",
        "settings.language": "اللغة",
        "language.system":   "لغة النظام",
        "language.ar":       "العربية",
        "language.en":       "English",
        "menu.searchPlaceholder": "ابحث في القرآن، أو اكتب صفحة أو سورة:آية…",
        "navigation.gotoPage":    "الانتقال إلى الصفحة {page}",
        "navigation.ayaHint":     "للانتقال إلى آية اكتب مثلاً {example}",
        "navigation.noAya":       "لا توجد هذه الآية: {sura} فيها {count} آية",
        "audio.playFromPage":     "استمع من هذه الصفحة",
        "audio.settings":         "إعدادات الصوت",
        "audio.mini.jump":        "الانتقال إلى الآية الجارية",
        "aya.play":               "استماع",
        "aya.tafsir":             "تفسير",
        "aya.copy":               "نسخ",
        "aya.copied":             "تم النسخ",
        "settings.display":       "العرض",
        "settings.showTips":      "كيفية الاستخدام",
        "settings.about":         "حول",
        "about.error":            "تعذر تحميل نص «حول».",
        "audio.skipSilence":      "تخطي الصمت في نهاية الآية",
        "menu.notes":             "الملاحظات",
        "aya.note":               "ملاحظة",
        "aya.notePlaceholder":    "اكتب ملاحظة…",
        "notes.empty":            "لا توجد ملاحظات بعد. المس آية ثم اضغط «ملاحظة»، أو اكتب بخط اليد على الصفحة من القائمة.",
        "notes.remove":           "حذف الملاحظة",
        "notes.edit":             "تعديل الملاحظة",
        "notes.handwriting":      "كتابة بخط اليد",
        "notes.page":             "صفحة",
        "notes.usage":            "الكتابة بخط اليد تشغل {used} من {max} كيلوبايت",
        "pen.draw":               "الكتابة",
        "pen.drawHint":           "الكتابة على الصفحة بالإصبع أو الفأرة",
        "pen.pen":                "قلم",
        "pen.marker":             "قلم تظليل",
        "pen.eraser":             "ممحاة",
        "pen.undo":               "تراجع",
        "pen.done":               "تم",
        "pen.color.ink":          "لون النص",
        "pen.color.red":          "أحمر",
        "pen.color.blue":         "أزرق",
        "pen.color.green":        "أخضر",
        "pen.color.yellow":       "أصفر",
        "pen.color.pink":         "وردي",
        "pen.full":               "مساحة الكتابة بخط اليد ممتلئة. احذف بعض الملاحظات.",
        "pen.storageFailed":      "تعذر حفظ الكتابة: التخزين ممتلئ.",
        "pen.pageFull":           "كتابة هذه الصفحة بلغت حدها. امسح بعض الخطوط.",
        "tips.title":             "كيفية الاستخدام",
        "tips.swipeTouch":        "اسحب يمينًا أو يسارًا لتقليب الصفحات",
        "tips.swipeMouse":        "استخدم الأسهم على الجانبين أو مفتاحي السهم لتقليب الصفحات",
        "tips.tap":               "المس أي آية للاستماع إليها أو قراءة تفسيرها أو نسخها",
        "tips.menuTouch":         "اسحب من أسفل الشاشة إلى أعلى لفتح القائمة: البحث والفهرس والإعدادات",
        "tips.menuMouse":         "اضغط زر القائمة في الزاوية: البحث والفهرس والإعدادات",
        "tips.ok":                "حسنًا",
        "menu.pageSlider":        "الصفحة",
    },

    en: {
        // ---- app.js ----
        "app.loading":        "Loading...",
        "app.buildingIndex":  "Preparing index...",

        // ---- audio.js ----
        "audio.nowPlaying.idle": "Nothing playing",
        "audio.action.pause":    "Pause",
        "audio.action.play":     "Play",

        "reciter.ajamy":              "Ahmed ibn Ali al-Ajamy",
        "reciter.alafasy":            "Mishary Rashid al-Afasy",
        "reciter.abdulbasitmurattal": "Abdul Basit Abdus Samad (Murattal)",
        "reciter.abdurrahmaansudais": "Abdur-Rahman As-Sudais",
        "reciter.husary":             "Mahmoud Khalil Al-Husary",
        "reciter.minshawi":           "Mohamed Siddiq Al-Minshawi",
        "reciter.hudhaify":           "Ali Al-Hudhaify",
        "reciter.shaatree":           "Abu Bakr Al-Shaatree",
        "reciter.mahermuaiqly":       "Maher Al Muaiqly",

        // ---- tafsir.js ----
        "tafsir.error.noServer":     "No tafsir server selected.",
        "tafsir.error.fetchFailed":  "Couldn't fetch the tafsir ({status}).",
        "tafsir.error.network":     "Couldn't reach the server. Check your internet connection.",
        "tafsir.ayaOnly":            "Aya only",
        "tafsir.chooseEdition":      "Choose an edition",
        "tafsir.loading":            "Loading...",
        "tafsir.error.consentDenied": "The server connection wasn't approved, so the tafsir couldn't be shown.",
        "tafsir.failover.message": "Couldn't get the data from the server \"{server}\". Try the next server?",
        "tafsir.failover.no":       "No",
        "tafsir.failover.yes":      "Try this server",
        "tafsir.failover.remember": "Try, and don't ask again",
        "tafsir.books.link":        "Manage downloaded books",
        "tafsir.books.title":       "Tafsir books",
        "tafsir.books.filter":      "Search for a tafsir or language…",
        "tafsir.books.summary":     "{count} on this device ({size})",
        "tafsir.books.downloaded":  "Downloaded",
        "tafsir.books.badge":       "Downloaded",
        "tafsir.books.hint":        "Each book is downloaded whole (114 files); some are tens of megabytes. Downloaded copies work without an internet connection.",
        "tafsir.offline.stored":    "Downloaded ({size})",
        "tafsir.offline.partial":   "Incomplete ({size})",
        "tafsir.offline.progress":  "{done} of {total}",
        "tafsir.offline.queued":    "Queued",
        "tafsir.offline.download":  "Download",
        "tafsir.offline.resume":    "Resume",
        "tafsir.offline.delete":    "Delete",
        "tafsir.offline.deleteConfirm": "Delete the downloaded copy of this book?",
        "tafsir.offline.failed":    "The download stopped: {reason}",
        "tafsir.offline.error.disk": "Couldn't write to storage.",
        "tafsir.empty":              "No tafsir for this aya in this edition.",
        "tafsir.editionsLoading":    "Loading the edition list...",
        "tafsir.editionsFailed":     "Couldn't load the edition list.",
        "tafsir.recentlyUsed":       "Recently used",
        "tafsir.noResults":          "No results.",

        // ---- consent.js ----
        "consent.message.audio":  "To play audio, the app needs to connect to the following server. Do you agree?",
        "consent.message.tafsir": "To show the tafsir/translation, the app needs to connect to the following server. Do you agree?",

        // ---- navigation.js ----
        "navigation.noResults":               "No results",
        "navigation.searchResultsTruncated":  "First {shown} of {total} results",
        "navigation.searchResultsCount":      "{count} results",
        "navigation.ayaCount":                "{count} verses",
        "navigation.juzu":                    "Juz {n}",
        "navigation.pageNumber":              "Page {page}",

        // ============ STATIC HTML TEXT ============
        "app.title":       "The Noble Quran",
        "nav.prevPage":    "Previous page",
        "nav.nextPage":    "Next page",
        "menu.title":      "Menu",
        "consent.title":   "External server connection",
        "consent.no":      "No",
        "consent.yes":     "Yes",
        "consent.remember": "Yes, and remember",
        "common.close":    "Close",
        "common.back":     "Back",
        "common.cancel":   "Cancel",
        "common.add":      "Add",
        "menu.suras":      "Index",
        "menu.page":       "Go to page",
        "menu.search":     "Search",
        "menu.audio":      "Listen",
        "audio.stop":      "Stop",
        "menu.tafsir":     "Tafsir & Translation",
        "menu.settings":   "Settings",
        "suras.filterPlaceholder": "Search for a sura or juz…",
        "suras.ariaLabel":         "Suras and juzus",
        "page.label":      "Page number (1 - 604)",
        "page.ariaLabel":  "Go to page",
        "page.go":         "Go",
        "search.placeholder": "Search the Quran…",
        "settings.theme":  "Theme",
        "theme.black":     "Black",
        "theme.white":     "White",
        "theme.yellow":    "Yellow",
        "settings.font":   "Font",
        "settings.hideDiacritics": "Hide diacritics",
        "settings.server": "Server",
        "audio.error.network":      "Couldn't reach the recitation server. Check your internet connection.",
        "audio.error.http":         "Couldn't fetch the recitation ({status}).",
        "audio.error.response":     "The recitation server's reply was not understood.",
        "audio.error.timings":      "The ayah timing data for this sura is not valid.",
        "audio.error.play":         "Couldn't play the recitation.",
        "audio.error.consentDenied": "Connecting to the server was not allowed, so the download stopped.",
        "audio.downloads.link":     "Manage downloaded recitations",
        "audio.downloads.title":    "Downloaded recitations",
        "audio.downloads.hint":     "Suras are downloaded whole from mp3quran.net; one sura can be tens of megabytes. Downloaded suras play without an internet connection when this source is selected. Cancel stops after the file in progress.",
        "audio.downloads.summary":  "Recitations on this device: {size}",
        "audio.downloads.count":    "{count} of {total} suras",
        "audio.downloads.progress": "{done} of {total}",
        "audio.downloads.working":  "Downloading…",
        "audio.downloads.all":      "Download all",
        "audio.downloads.download": "Download",
        "audio.downloads.delete":   "Delete",
        "audio.downloads.deleteAll": "Delete all",
        "audio.downloads.suras":    "Suras",
        "audio.downloads.hideSuras": "Hide",
        "audio.downloads.deleteConfirm": "Delete the downloaded copy of this sura?",
        "audio.downloads.deleteAllConfirm": "Delete all downloaded suras of this reciter?",
        "audio.downloads.failed":   "The download stopped: {reason}",
        "audio.downloads.error.disk":   "Couldn't write to storage.",
        "audio.downloads.error.verify": "The downloaded file did not match what was expected, so it was not kept.",
        "audio.loading":            "Loading recitation…",
        "audio.downloads.activity": "Downloading recitations: {done} of {total}",
        "tafsir.offline.activity":  "Downloading {name}: {done} of {total}",
        "audio.reader":    "Reciter",
        "audio.autoAdvance": "Automatically advance to the next aya",
        "aya.prev":        "Previous aya",
        "aya.next":        "Next aya",
        "tafsir.addServer":         "Add a custom server",
        "tafsir.serverNameLabel":   "Server name (optional)",
        "tafsir.serverNamePlaceholder": "e.g. My private server",
        "tafsir.serverUrlLabel":    "Server URL",
        "tafsir.customServerNote": "This is a custom server",
        "tafsir.removeServer":     "Remove server",
        "tafsir.editionLabel":     "Default edition (tafsir / translation)",
        "tafsir.serverLabel":      "Default server",
        "tafsir.hint": "You'll be asked to confirm the server connection before the first tafsir request.",
        "tafsir.editionFilterPlaceholder": "Search for a tafsir or language…",
        "tafsir.editionsAriaLabel":        "Editions",
        "tafsir.settingsButton":   "Tafsir settings",
        "aya.playFromHere": "Play from here",
        "settings.language": "Language",
        "language.system":   "System language",
        "language.ar":       "العربية",
        "language.en":       "English",
        "menu.searchPlaceholder": "Search, or type a page or sura:aya…",
        "navigation.gotoPage":    "Go to page {page}",
        "navigation.ayaHint":     "To jump to an aya, type e.g. {example}",
        "navigation.noAya":       "No such aya: {sura} has {count} ayas",
        "audio.playFromPage":     "Listen from this page",
        "audio.settings":         "Audio settings",
        "audio.mini.jump":        "Go to the playing aya",
        "aya.play":               "Listen",
        "aya.tafsir":             "Tafsir",
        "aya.copy":               "Copy",
        "aya.copied":             "Copied",
        "settings.display":       "Display",
        "settings.showTips":      "How to use",
        "settings.about":         "About",
        "about.error":            "Couldn't load the about text.",
        "audio.skipSilence":      "Skip silence at the end of each aya",
        "menu.notes":             "Notes",
        "aya.note":               "Note",
        "aya.notePlaceholder":    "Write a note…",
        "notes.empty":            "No notes yet. Tap an aya, then Note, or write on a page by hand from the menu.",
        "notes.remove":           "Remove note",
        "notes.edit":             "Edit note",
        "notes.handwriting":      "Handwriting",
        "notes.page":             "Page",
        "notes.usage":            "Handwriting uses {used} of {max} KB",
        "pen.draw":               "Draw",
        "pen.drawHint":           "Draw on the page with a finger or the mouse",
        "pen.pen":                "Pen",
        "pen.marker":             "Highlighter",
        "pen.eraser":             "Eraser",
        "pen.undo":               "Undo",
        "pen.done":               "Done",
        "pen.color.ink":          "Text colour",
        "pen.color.red":          "Red",
        "pen.color.blue":         "Blue",
        "pen.color.green":        "Green",
        "pen.color.yellow":       "Yellow",
        "pen.color.pink":         "Pink",
        "pen.full":               "Handwriting storage is full. Delete some notes.",
        "pen.storageFailed":      "Could not save the handwriting: storage is full.",
        "pen.pageFull":           "This page holds as much handwriting as it can. Erase some strokes.",
        "tips.title":             "How to use",
        "tips.swipeTouch":        "Swipe left or right to turn pages",
        "tips.swipeMouse":        "Use the side arrows or the arrow keys to turn pages",
        "tips.tap":               "Tap any aya to listen to it, read its tafsir or copy it",
        "tips.menuTouch":         "Swipe up from the bottom of the screen for the menu: search, index and settings",
        "tips.menuMouse":         "Click the menu button in the corner: search, index and settings",
        "tips.ok":                "Got it",
        "menu.pageSlider":        "Page",
    },
};

const SUPPORTED_LANGS = ["ar", "en"];
const LANG_STORAGE_KEY = "quran-lang";

// "system" is stored as-is (meaning "keep following the device"), rather
// than resolved once and forgotten, so a later OS-level language change
// keeps being picked up on the next launch instead of sticking to
// whatever happened to be detected the first time.
function systemLanguage() {
    const raw = (navigator.language || navigator.languages?.[0] || "en").toLowerCase();
    return raw.startsWith("ar") ? "ar" : "en";
}

function resolveLanguage(pref) {
    return SUPPORTED_LANGS.includes(pref) ? pref : systemLanguage();
}

let currentLang = resolveLanguage(storage.getItem(LANG_STORAGE_KEY) || "system");

export function getLanguage() {
    return currentLang;
}

// "system" is a valid value here too (see systemLanguage() above) --
// pass it to go back to following the device's own language.
export function getLanguagePreference() {
    return storage.getItem(LANG_STORAGE_KEY) || "system";
}

// Persists the choice and reloads the page. A live, in-place re-layout
// would also need to be correct for: text direction (menus/labels are
// authored RTL-first; the Quran reading area itself stays RTL regardless
// of UI language and is unaffected either way), ViewPager's swipe
// direction, and every already-rendered dynamic label -- a reload is far
// more likely to be *actually* correct than trying to patch all of that
// live, at the cost of one page load, which only happens right after the
// user deliberately changes this setting.
export function setLanguage(pref) {
    storage.setItem(LANG_STORAGE_KEY, pref);
    location.reload();
}

// Call once at startup, before anything reads document direction (e.g.
// before ViewPager is constructed) -- note this only ever affects the
// *chrome* (menus, panels, labels); the Quran reading area keeps its own
// fixed dir="rtl" regardless of UI language, same as before this existed.
export function applyDocumentLanguage() {
    document.documentElement.lang = currentLang;
    const dir = currentLang === "ar" ? "rtl" : "ltr";
    document.documentElement.dir = dir;

    // Setting <html>'s dir alone doesn't reach panel/menu text: this
    // app's chrome was authored back when it was Arabic-only, with an
    // explicit `direction: rtl` in style.css on the overlay panels/menu
    // rather than relying on inherited direction -- an author stylesheet
    // rule like that beats the UA's own `[dir]`-attribute default, so
    // toggling the *attribute* alone has no visual effect. Setting it
    // inline here wins over any non-!important stylesheet rule, which is
    // what actually flips it. Elements that must stay RTL regardless of
    // UI language (Quran text, the aya panel's own title -- see
    // index.html's dir="rtl" on #aya-title/#aya-text) still win over
    // this, since an element's own explicit dir/style always beats
    // whatever its ancestor panel is set to here.
    for (const el of document.querySelectorAll(
            "#sheet, .overlay-panel, #panel-consent, #btn-menu, #overlay-backdrop")) {
        el.dir = dir;
        el.style.direction = dir;
    }

    // The "back" chevron (icons.js's "chevron-back") is drawn pointing
    // right, matching "back" in RTL/Arabic reading; in LTR/English,
    // "back" reads as pointing left, so every .icon-back button needs
    // mirroring specifically when the UI is LTR. Scoped to .icon-back
    // only -- .nav-prev/.nav-next (the page-turn arrows) reuse the same
    // base icon but have their own separate mirroring in style.css for
    // page-turn direction, which has nothing to do with UI language and
    // must not be touched here.
    for (const el of document.querySelectorAll(".icon-back")) {
        el.style.transform = dir === "ltr" ? "scaleX(-1)" : "";
    }
}

// t("tafsir.error.fetchFailed", { status: 404 }) -> "Couldn't fetch the
// tafsir (404)." Falls back to English, then to the raw key itself, so a
// missing translation degrades to *something* visible rather than
// throwing or rendering blank.
export function t(key, vars) {
    const dict = STRINGS[currentLang] || STRINGS.en;
    let str = dict[key] ?? STRINGS.en[key] ?? key;
    if (vars) {
        for (const k of Object.keys(vars)) {
            str = str.replaceAll(`{${k}}`, vars[k]);
        }
    }
    return str;
}

// Renders a number in the menus and panels: Arabic-Indic digits when the UI
// language is Arabic, ordinary digits otherwise. The Quran text itself (page
// header, aya markers) keeps Arabic-Indic digits in every language; that is
// render.js, which calls toArabicDigits directly.
export function localizeNumber(n) {
    return currentLang === "ar" ? toArabicDigits(n) : String(n);
}

// Applies data-i18n[-attr]="key" markup anywhere under `root`:
//   <span data-i18n="menu.suras">...</span>            -- textContent
//   <input data-i18n-placeholder="search.placeholder">  -- placeholder
//   <button data-i18n-aria-label="menu.close">          -- aria-label
//   <button data-i18n-title="menu.close">               -- title
// Safe to call more than once (e.g. after injecting new panel markup, or
// never at all if index.html hasn't been annotated with these yet -- it
// simply finds nothing to do).
export function applyTranslations(root = document) {
    for (const el of root.querySelectorAll("[data-i18n]")) {
        el.textContent = t(el.dataset.i18n);
    }
    for (const el of root.querySelectorAll("[data-i18n-placeholder]")) {
        el.placeholder = t(el.dataset.i18nPlaceholder);
    }
    for (const el of root.querySelectorAll("[data-i18n-aria-label]")) {
        el.setAttribute("aria-label", t(el.dataset.i18nAriaLabel));
    }
    for (const el of root.querySelectorAll("[data-i18n-title]")) {
        el.title = t(el.dataset.i18nTitle);
    }
}
