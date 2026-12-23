// public/js/legalGuideI18n.js
// Multilingual EN / ไทย / 中文 / العربية switcher + RTL support for guide.html, terms.html, privacy.html
(function initLegalGuideI18n() {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const LOCALE_KEY = "aiLearning_guideLocale";
  const LOCALE_BY_LANG = { en: "en-GB", th: "th-TH", zh: "zh-CN", ar: "ar-SA" };

  function normalizeLang(raw) {
    const s = String(raw || "").trim().toLowerCase();
    if (s.startsWith("th")) return "th";
    if (s.startsWith("zh") || s.startsWith("cmn")) return "zh";
    if (s.startsWith("ar")) return "ar";
    return "en";
  }

  function readLang() {
    try {
      const qs = new URLSearchParams(window.location.search).get("lang");
      if (qs) return normalizeLang(qs);
      const saved = localStorage.getItem(LOCALE_KEY) || sessionStorage.getItem(LOCALE_KEY);
      if (saved) return normalizeLang(saved);
    } catch (_) {}
    return "en";
  }

  const PAGE_COPY = {
    terms: {
      en: {
        title: "Terms of Service & Usage Agreement",
        meta: "Effective Date: 22 December 2026 · Platform: AI Learning (Andre's Intelligent Learning)",
        navPrivacy: "Privacy Policy",
        navBack: "Back to Sign In",
        banner: "",
        sec6dTitle: "6D. Lesson URL Longevity, Cold Archive & Account Closure",
        sec2bTitle: "2B. Creator Profit-Share, 2-Tier Referral & High Master Creator Programme",
        sec2bItems: [
          "Standard 2-Tier Profit-Share (10% Tier 1 + 1% Tier 2): Share your universal /level-test?ref=<yourUid> link to earn 10% of settled actual net profit (excluding pass-through AI/payment costs and promo credits) from direct invitees, plus 1% from Tier-2 invitees.",
          "Vetted High Master Creators (50% Tier 1 + 1% Tier 2): Explicitly vetted educators/creators who meet the minimum-invited-users qualification agreement earn 50% Tier-1 net profit share plus 1% Tier 2.",
          "Altruistic Give-$3 / Get-$3 Credits: New referred users receive a one-off $3.00 Welcome Credit on first settled top-up, and the referrer receives $3.00 in lesson credit.",
          "Accrual Ledger, 14-Day Maturity & Payouts: Commissions mature after a 14-day refund safety window. Swap >= $1.00 instantly into Wallet Credits ($0 fee) or withdraw monthly via Stripe Connect Express (>= $25) or Wise (>= $50).",
          "Zero Upfront Fees & 4-Layer Anti-Exploitation: Participation is 100% free and tied solely to real paid lesson usage. Self-referrals, duplicate accounts, alias/+tag tricks, disposable emails, and promo farming are blocked."
        ],
        sec6dItems: [
          "Active Accounts: Lesson URLs and published lesson files remain live indefinitely while your Material Creator account is active — zero unexpected mid-semester link expiry.",
          "24-Month Cold Archive: Any lesson untouched for 24 consecutive months on an inactive $0-balance account may move to ultra-low-cost cold storage with a 30-day advance email notice prior to permanent purge.",
          "Account Closure — Day 0: Immediately revokes Google Classroom OAuth tokens, disables login, stops non-statutory emails, and begins a 30-day accidental-closure grace window.",
          "Account Closure — Day 30 (UK GDPR Erasure): Permanently deletes users/{uid} PII (name, email, student rosters) and deactivates private Courses and Lessons (clean \"This lesson is no longer available\" notice).",
          "6-Year Statutory Ledger Retention: Minimal anonymized invoice/billingLedger records and Stripe receipts are retained for 6 years strictly as required by UK HMRC tax law.",
          "Eternalised Hall of Fame & Forever Pack: Publicly contributed or \"eternalised\" lessons (winning/high-completion showcase lessons or creator-elected Public Library contributions) remain live anonymized as \"Community Educator\", and departing users may download a free Forever Pack (Magazine PDF + portable copy) before closure."
        ]
      },
      th: {
        title: "ข้อกำหนดการให้บริการและข้อตกลงการใช้งาน",
        meta: "มีผลบังคับใช้: 22 ธันวาคม 2026 · แพลตฟอร์ม: AI Learning (Andre's Intelligent Learning)",
        navPrivacy: "นโยบายความเป็นส่วนตัว",
        navBack: "กลับไปหน้าเข้าสู่ระบบ",
        banner: "สรุปสำคัญ (ภาษาไทย): AI Learning ใช้กระเป๋าเงิน Pay-As-You-Go ไม่มีค่ารายเดือน หากปิดบัญชีจะมีระยะเวลาผ่อนผัน 30 วัน ลบข้อมูลส่วนบุคคลในวันที่ 30 เก็บหลักฐานบัญชีภาษี 6 ปีตามกฎหมายสหราชอาณาจักร และบทเรียนสาธารณะที่บันทึกถาวร (Eternalised) จะคงอยู่โดยไม่ระบุชื่อผู้สร้าง",
        sec6dTitle: "6D. อายุการใช้งานลิงก์บทเรียน การเก็บถาวร และการปิดบัญชี",
        sec2bTitle: "2B. โปรแกรมแบ่งปันกำไรผู้สร้าง (Profit-Share 2 ระดับ) และ High Master Creator",
        sec2bItems: [
          "แบ่งปันกำไรมาตรฐาน 2 ระดับ (10% ระดับ 1 + 1% ระดับ 2): แชร์ลิงก์ /level-test?ref=<yourUid> เพื่อรับ 10% ของกำไรสุทธิจริงจากผู้ใช้ที่ชวนโดยตรง และ 1% จากระดับที่ 2 (ไม่รวมต้นทุน AI/Stripe และเครดิตฟรี)",
          "High Master Creators ที่ผ่านการรับรอง (50% ระดับ 1 + 1% ระดับ 2): ผู้สร้างที่ผ่านการอนุมัติและเงื่อนไขจำนวนผู้ได้รับเชิญขั้นต่ำจะได้รับส่วนแบ่งกำไรสุทธิระดับ 1 สูงถึง 50% พร้อม 1% ระดับ 2",
          "เครดิต Give-$3 / Get-$3: ผู้ใช้ใหม่ที่เติมเงินครั้งแรกผ่านลิงก์ของคุณจะได้รับเครดิตต้อนรับ $3.00 และผู้แนะนำได้รับเครดิตบทเรียน $3.00",
          "ระยะเวลาตรวจสอบ 14 วันและการถอนเงิน: แลกเป็นเครดิตกระเป๋าเงินได้ทันทีตั้งแต่ $1.00 (ฟรีค่าธรรมเนียม) หรือถอนเงินสดรายเดือนผ่าน Stripe Connect Express (ขั้นต่ำ $25) หรือ Wise (ขั้นต่ำ $50)",
          "ไม่มีค่าสมัครและระบบป้องกันการทุจริต 4 ชั้น: เข้าร่วมฟรี 100% รายได้มาจากการใช้งานจริงเท่านั้น ระบบบล็อกการชวนตัวเอง บัญชีซ้ำ อีเมลชั่วคราว และการใช้เครดิตฟรีเพื่อสร้างยอด"
        ],
        sec6dItems: [
          "บัญชีที่ใช้งานอยู่: ลิงก์บทเรียนและข้อมูลบทเรียนจะออนไลน์ตลอดไปตราบเท่าที่บัญชียังใช้งานอยู่",
          "การย้ายเข้าคลังเก็บเย็น (Cold Archive) 24 เดือน: บทเรียนที่ไม่มีการใช้งานติดต่อกัน 24 เดือนบนบัญชีที่ไม่เคลื่อนไหว (ยอดเงิน $0) จะได้รับอีเมลแจ้งเตือนล่วงหน้า 30 วันก่อนย้ายหรือลบ",
          "การปิดบัญชี — วันที่ 0: เพิกถอนโทเค็น Google Classroom ทันที ปิดการเข้าสู่ระบบ หยุดอีเมลที่ไม่ใช่ข้อบังคับ และเริ่มช่วงผ่อนผัน 30 วัน",
          "การปิดบัญชี — วันที่ 30 (UK GDPR): ลบข้อมูลส่วนบุคคล (ชื่อ อีเมล รายชื่อนักเรียน) และปิดใช้งานคอร์ส/บทเรียนส่วนตัวทั้งหมดอย่างถาวร",
          "การจัดเก็บบันทึกทางบัญชี 6 ปี: ข้อมูลใบแจ้งหนี้/billingLedger แบบไม่ระบุตัวตนจะถูกเก็บรักษา 6 ปีตามข้อกำหนดภาษี HMRC ของสหราชอาณาจักร",
          "บทเรียนถาวร (Eternalised) และ Forever Pack: บทเรียนที่ชนะการประกวดหรือผู้สร้างเลือกแบ่งปันในคลังสาธารณะจะคงอยู่ภายใต้ชื่อ \"Community Educator\" และผู้ใช้สามารถดาวน์โหลด Forever Pack ฟรีก่อนปิดบัญชี"
        ]
      },
      zh: {
        title: "服务条款与使用协议",
        meta: "生效日期：2026年12月22日 · 平台：AI Learning (Andre's Intelligent Learning)",
        navPrivacy: "隐私政策",
        navBack: "返回登录页",
        banner: "中文摘要：AI Learning 采用透明按需预付钱包（无月费）。第 6D 条明确规定：活跃账号的课程链接长期有效；闲置 24 个月将在提前 30 天邮件通知后归档；注销账号提供 30 天宽限期，第 30 天清除个人资料与私密课程，匿名税务账本按英国 HMRC 法律保留 6 年，永久化（Eternalised）公开课程将匿名保留。",
        sec6dTitle: "6D. 课程链接有效期、冷归档与账号注销政策",
        sec2bTitle: "2B. 创作者两级利润分成（Profit-Share）与 High Master Creator 计划",
        sec2bItems: [
          "标准两级利润分成（一级 10% + 二级 1%）：分享专属链接 /level-test?ref=<yourUid>，即可获得直接邀请用户（一级）实际结算净利润的 10%，以及二级受邀用户净利润的 1%（不含 AI/支付通道成本及赠金）。",
          "官方认证 High Master Creators（一级 50% + 二级 1%）：经平台审核批准并达成最低有效邀请协议的资深创作者与教育者，可享高达 50% 的一级净利润分成及 1% 二级分成。",
          "互惠 Give-$3 / Get-$3 欢迎赠金：受邀新用户完成首次实付充值后可获 $3.00 欢迎赠金，推荐人同步获得 $3.00 课程额度。",
          "14 天结算冷静期与提现门槛：佣金经 14 天退款安全期后生效；满 $1.00 可免费即时转为课程钱包余额，或满 $25（Stripe Connect Express）/ 满 $50（Wise）按月提现。",
          "零入门费与 4 层防滥用风控：完全免费参与，收益严格来自真实付费课程消耗；系统自动拦截自我推荐、小号/邮箱别名套利、一次性邮箱及赠金刷单行为。"
        ],
        sec6dItems: [
          "活跃账号：只要创作者账号保持活跃，已生成的课程链接与课程数据将长期保持在线，绝不在学期中途失效。",
          "24 个月冷归档保护：对于余额为 $0 且连续 24 个月未使用的闲置课程，系统将在永久清理前 30 天发送邮件提前通知。",
          "账号注销 — 第 0 天：立即吊销 Google Classroom OAuth 授权令牌，停用登录与非必要邮件，并开启 30 天误删宽限期。",
          "账号注销 — 第 30 天（UK GDPR 删除权）：永久删除 users/{uid} 个人身份信息（姓名、邮箱、学生花名册）并停用所有私密课程。",
          "6 年法定税务账本保留：依据英国 HMRC 税法要求，匿名化交易与 billingLedger 发票记录将依法保留 6 年。",
          "永恒殿堂（Eternalised）与 Forever Pack：获奖或创作者自愿永久公开的示范课程将以“Community Educator”署名继续免费服务社区；离站用户亦可免费一键下载 Forever Pack 离线保存。"
        ]
      },
      ar: {
        title: "شروط الخدمة واتفاقية الاستخدام",
        meta: "تاريخ السريان: 22 ديسمبر 2026 · المنصة: AI Learning (Andre's Intelligent Learning)",
        navPrivacy: "سياسة الخصوصية",
        navBack: "العودة لتسجيل الدخول",
        banner: "ملخص بالعربية: تعمل منصة AI Learning بنظام المحفظة المدفوعة حسب الاستخدام دون اشتراك شهري. يوضح البند 6D استمرار روابط الدروس للنشطين، والأرشفة بعد 24 شهراً من الخمول مع إشعار قبل 30 يوماً، وفترة سماح 30 يوماً عند إغلاق الحساب قبل مسح البيانات الشخصية والاحتفاظ بالسجلات الضريبية المجهولة لمدة 6 سنوات.",
        sec6dTitle: "6D. استمرارية روابط الدروس والأرشفة وإغلاق الحساب",
        sec2bTitle: "2B. برنامج مشاركة الأرباح من مستويين (Profit-Share) وبرنامج High Master Creator",
        sec2bItems: [
          "مشاركة الأرباح القياسية من مستويين (10% المستوى الأول + 1% المستوى الثاني): شارك رابطك /level-test?ref=<yourUid> لتربح 10% من صافي الربح الفعلي للمدعوين مباشرة و1% من المستوى الثاني (باستثناء تكاليف الذكاء الاصطناعي والرصيد الترويجي).",
          "صناع المحتوى المعتمدون High Master Creators (50% المستوى الأول + 1% المستوى الثاني): يحصل المبدعون المعتمدون المستوفون لاتفاقية الحد الأدنى للدعوات على حصة 50% من صافي ربح المستوى الأول.",
          "رصيد الترحيب المتبادل Give-$3 / Get-$3: يحصل المستخدم الجديد على رصيد ترحيب بقيمة $3.00 عند أول شحن مؤكد ويحصل المُحيل على $3.00 رصيد دروس.",
          "فترة الأمان 14 يوماً وحدود السحب: يمكن تحويل الأرباح الناضجة ابتداءً من $1.00 فوراً لرصيد المحفظة دون رسوم، أو السحب شهرياً عبر Stripe Connect Express ($25+) أو Wise ($50+).",
          "بدون رسوم اشتراك ومع حماية ضد الاستغلال من 4 طبقات: المشاركة مجانية 100% ومرتبطة فقط بالاستخدام المدفوع الفعلي، مع حظر الإحالة الذاتية والحسابات المكررة."
        ],
        sec6dItems: [
          "الحسابات النشطة: تبقى روابط الدروس وملفات الدروس متاحة بشكل دائم طوال نشاط حساب منشئ المحتوى.",
          "الأرشفة الباردة بعد 24 شهراً: أي درس غير مستخدم لمدة 24 شهراً متتالية في حساب غير نشط برصيد $0 يُرسل بشأنه إشعار بريدي مسبق قبل 30 يوماً.",
          "إغلاق الحساب — اليوم 0: إلغاء فوري لرموز Google Classroom، وتعطيل الدخول، وبدء فترة سماح مدتها 30 يوماً.",
          "إغلاق الحساب — اليوم 30 (UK GDPR): مسح نهائي للبيانات الشخصية وقوائم الطلاب وتعطيل الدروس الخاصة.",
          "حفظ السجلات الضريبية لمدة 6 سنوات: الاحتفاظ بسجلات الفواتير المجهولة وفق متطلبات هيئة الضرائب البريطانية HMRC.",
          "الدروس المُخلّدة (Eternalised) وحزمة Forever Pack: تبقى الدروس العامة المختارة منسوبة إلى \"Community Educator\"، ويمكن تنزيل حزمة Forever Pack مجاناً قبل الإغلاق."
        ]
      }
    },
    privacy: {
      en: {
        title: "Privacy Policy",
        meta: "Effective Date: 22 December 2026 · Platform: AI Learning (Andre's Intelligent Learning)",
        navTerms: "Terms of Service",
        navBack: "Back to Sign In",
        banner: "",
        sec6dTitle: "6D. Lesson Longevity, Statutory Retention & Right to Erasure",
        sec6dItems: [
          "Active Lessons: Compiled lesson JSON (~30–60 KB) stays live indefinitely while your account is active. Inactive $0-balance lessons untouched for 24 months receive 30-day advance email notice before cold-archive purge.",
          "Day-0 Account Closure: Immediately revokes Google Classroom refresh/access tokens, halts non-statutory communications, and starts a 30-day recovery grace period.",
          "Day-30 Erasure: Permanently purges users/{uid} PII (displayName, email, student rosters) and deletes/deactivates private Courses and Lessons (leaving clean unavailable notices).",
          "6-Year HMRC Statutory Retention: Anonymized billingLedger and Stripe invoice records are retained for 6 years solely for statutory accounting and UK tax compliance.",
          "Eternalised Public Lessons & Forever Pack: Lessons eternalised into the Public Library or Hall of Fame remain live attributed to \"Community Educator\", and users may download a free Forever Pack (PDF + portable offline copy)."
        ]
      },
      th: {
        title: "นโยบายความเป็นส่วนตัว",
        meta: "มีผลบังคับใช้: 22 ธันวาคม 2026 · แพลตฟอร์ม: AI Learning (Andre's Intelligent Learning)",
        navTerms: "ข้อกำหนดการให้บริการ",
        navBack: "กลับไปหน้าเข้าสู่ระบบ",
        banner: "สรุปความเป็นส่วนตัว (ภาษาไทย): AI Learning ปฏิบัติตามข้อกำหนด Google API Limited Use ไม่ขายข้อมูลผู้ใช้หรือข้อมูลนักเรียน และรองรับการลบข้อมูลใน 30 วันหลังปิดบัญชี (ยกเว้นบันทึกภาษี 6 ปีตามกฎหมาย)",
        sec6dTitle: "6D. การเก็บรักษาบทเรียน อายุข้อมูลตามกฎหมาย และสิทธิในการลบข้อมูล",
        sec6dItems: [
          "บทเรียนที่ใช้งานอยู่: ข้อมูลบทเรียนยังคงใช้งานได้ต่อเนื่องตราบที่บัญชีเปิดอยู่ บทเรียนที่หยุดใช้งาน 24 เดือนจะได้รับแจ้งเตือนล่วงหน้า 30 วัน",
          "วันที่ 0 ของการปิดบัญชี: เพิกถอนโทเค็น Google Classroom ทันที หยุดอีเมลทั่วไป และให้เวลาผ่อนผัน 30 วัน",
          "วันที่ 30 การลบข้อมูล: ลบข้อมูลส่วนบุคคล (ชื่อ อีเมล รายชื่อนักเรียน) และบทเรียนส่วนตัวทั้งหมดอย่างถาวร",
          "การเก็บรักษาตามกฎหมาย HMRC 6 ปี: เก็บเฉพาะบันทึก billingLedger แบบไม่ระบุตัวตนเพื่อการบัญชีและภาษีในสหราชอาณาจักร",
          "บทเรียนสาธารณะถาวรและ Forever Pack: บทเรียนที่เลือกเผยแพร่ถาวรจะแสดงชื่อผู้เขียนเป็น \"Community Educator\" และสามารถดาวน์โหลด Forever Pack ฟรี"
        ]
      },
      zh: {
        title: "隐私政策",
        meta: "生效日期：2026年12月22日 · 平台：AI Learning (Andre's Intelligent Learning)",
        navTerms: "服务条款",
        navBack: "返回登录页",
        banner: "中文隐私摘要：AI Learning 严格遵守 Google API 有限使用政策，绝不出售教师或学生数据，亦不用于广告或通用模型训练。申请注销后 30 天内彻底清除个人身份信息（仅依法保留 6 年匿名税务账本）。",
        sec6dTitle: "6D. 课程留存、法定税务保留与被遗忘权",
        sec6dItems: [
          "活跃课程长期有效；连续 24 个月未访问的闲置免费课程将在提前 30 天邮件提醒后进行冷归档清理。",
          "注销第 0 天：立即吊销 Google Classroom 离线令牌与访问权限，停止非必要邮件，开启 30 天宽限期。",
          "注销第 30 天：永久清除 users/{uid} 个人资料（姓名、邮箱、学生名单）及私密课程。",
          "6 年 HMRC 法定留存：仅依据英国税法保留匿名化 billingLedger 与 Stripe 账单记录。",
          "永恒化公开课程与 Forever Pack：入选公开库或荣誉殿堂的课程以“Community Educator”匿名保留，用户可免费下载 Forever Pack。"
        ]
      },
      ar: {
        title: "سياسة الخصوصية",
        meta: "تاريخ السريان: 22 ديسمبر 2026 · المنصة: AI Learning (Andre's Intelligent Learning)",
        navTerms: "شروط الخدمة",
        navBack: "العودة لتسجيل الدخول",
        banner: "ملخص الخصوصية بالعربية: تلتزم منصة AI Learning بسياسة الاستخدام المحدود لـ Google API ولا تبيع بيانات المعلمين أو الطلاب مطلقاً، وتتيح مسح البيانات الشخصية خلال 30 يوماً من إغلاق الحساب مع الاحتفاظ بالسجلات الضريبية المجهولة لمدة 6 سنوات فقط.",
        sec6dTitle: "6D. بقاء الدروس، والاحتفاظ القانوني، وحق المسح",
        sec6dItems: [
          "تظل الدروس النشطة متاحة دائماً، وتُرسل إشعارات قبل 30 يوماً من أرشفة الدروس الخاملة لمدة 24 شهراً.",
          "اليوم 0 لإغلاق الحساب: إلغاء فوري لرموز Google Classroom وبدء مهلة 30 يوماً.",
          "اليوم 30 للمسح: حذف البيانات الشخصية وقوائم الطلاب والدروس الخاصة نهائياً.",
          "الاحتفاظ الضريبي لمدة 6 سنوات: حفظ سجلات الفواتير المجهولة التزاماً بقوانين HMRC البريطانية.",
          "الدروس العامة المخلّدة وحزمة Forever Pack: تبقى منسوبة إلى \"Community Educator\" مع إتاحة تنزيل نسخة شخصية مجانية."
        ]
      }
    },
    guide: {
      en: {
        title: "AI Learning User Guide",
        meta: "Plain-English walkthrough for Material Creators, teachers, and students — printable and free to share.",
        tabTeacher: "Teacher & Creator Guide",
        tabStudent: "Student Guide",
        banner: ""
      },
      th: {
        title: "คู่มือการใช้งาน AI Learning",
        meta: "คู่มือเข้าใจง่ายสำหรับผู้สร้างบทเรียน ครูผู้สอน และนักเรียน — รองรับภาษาไทยและสลับภาษาได้ทันที",
        tabTeacher: "คู่มือครูและผู้สร้างบทเรียน",
        tabStudent: "คู่มือนักเรียน",
        banner: "สรุปคู่มือภาษาไทย: สร้างบทเรียนระดับ A0–C2 ด้วย AI Lesson Studio (คลิก ? Help Me เพื่อฟังเสียงภาษาไทยจาก Clara/Oliver) นักเรียนสามารถคลิกคำศัพท์เพื่อเปิดระบบ Word-Clearing เจาะลึกรากศัพท์ พยางค์ และหน่วยเสียงได้สูงสุด 4 ระดับฟรี พร้อมระบบให้คะแนนอัตโนมัติ 80/20"
      },
      zh: {
        title: "AI Learning 用户指南",
        meta: "面向课程创作者、教师与学生的清晰使用指南 — 支持中英泰阿四语即时切换。",
        tabTeacher: "教师与创作者指南",
        tabStudent: "学生指南",
        banner: "中文核心速览：在 AI Lesson Studio 中选择 A0–C2 级别、主题与 Learning Point (LP) 即可生成 20 项互动课堂活动；学生可随时点击任意单词开启 4 层递归词义解析（Word-Clearing，含词源与词缀拆解），系统自动按 80% 首答掌握度 + 20% 顺序规范度评分并同步至 Google Classroom。"
      },
      ar: {
        title: "دليل استخدام AI Learning",
        meta: "دليل مبسط لمنشئي الدروس والمعلمين والطلاب — يدعم العربية والإنجليزية والتايلاندية والصينية.",
        tabTeacher: "دليل المعلم ومنشئ المحتوى",
        tabStudent: "دليل الطالب",
        banner: "ملخص الدليل بالعربية: أنشئ دروساً تفاعلية من A0 إلى C2 عبر AI Lesson Studio، مع استكشاف الكلمات وأصولها ومقاطعها الصوتية حتى 4 مستويات (Word-Clearing)، وتقييم تلقائي بنسبة 80/20 متكامل مع Google Classroom."
      }
    }
  };

  function renderSwitcher(pageKey, curLang) {
    const header = document.querySelector("header");
    if (!header || document.getElementById("legalLangWrap")) return;
    const nav = header.querySelector("nav") || header;
    const label = document.createElement("label");
    label.id = "legalLangWrap";
    label.style.cssText = "display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:rgba(30,58,138,0.28);border:1px solid rgba(125,211,252,0.4);color:#e0f2fe;font-size:0.82rem;font-weight:600;cursor:pointer;";
    label.innerHTML = `
      <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" style="display:block;flex-shrink:0;">
        <circle cx="12" cy="12" r="10.2" fill="#1d4ed8" stroke="#93c5fd" stroke-width="1.1"/>
        <circle cx="10.5" cy="10.2" r="8.2" fill="#3b82f6" fill-opacity="0.62"/>
        <path d="M6.4 7.2c1.1-.9 2.9-1.2 3.8-.4.6.6-.2 1.7.4 2.4.7.8 2.1.4 2.6 1.2.4.7-.6 1.8-.3 2.7.3.8 1.5 1.1 1.3 2.1-.2 1.2-1.8 2.4-2.8 2.1-.9-.3-.8-1.8-1.5-2.5-.8-.8-2.2-.8-2.7-1.8-.4-.8.1-2-.4-2.8-.6-.8-1.4-1.3-.4-3z" fill="#34d399"/>
        <path d="M15.1 5.4c1.3.4 2.8 1.4 3.4 2.8.5 1.1-.2 2.4-1.1 2.7-.8.3-1.4-.6-2.1-.4-.8.2-1.3 1.4-2.1 1-.8-.4-.5-1.9.1-2.8.6-.9.8-2.2 1.8-3.3z" fill="#10b981"/>
      </svg>
      <select id="legalLangSelect" aria-label="Choose language" style="background:transparent;color:#e0f2fe;border:none;outline:none;font-weight:600;cursor:pointer;">
        <option value="en" style="background:#0f172a;color:#f8fafc;">EN</option>
        <option value="th" style="background:#0f172a;color:#f8fafc;">ไทย</option>
        <option value="zh" style="background:#0f172a;color:#f8fafc;">中文</option>
        <option value="ar" style="background:#0f172a;color:#f8fafc;">العربية</option>
      </select>
    `;
    nav.prepend(label);
    const sel = label.querySelector("#legalLangSelect");
    sel.value = curLang;
    sel.addEventListener("change", () => {
      const next = normalizeLang(sel.value);
      try {
        localStorage.setItem(LOCALE_KEY, LOCALE_BY_LANG[next] || "en-GB");
      } catch (_) {}
      applyLang(pageKey, next);
    });
  }

  function applyLang(pageKey, lang) {
    const pack = PAGE_COPY[pageKey]?.[lang] || PAGE_COPY[pageKey]?.en;
    if (!pack) return;
    document.documentElement.lang = lang === "zh" ? "zh-CN" : lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";

    const h1 = document.querySelector("h1");
    if (h1 && pack.title) h1.textContent = pack.title;
    const meta = document.querySelector(".meta");
    if (meta && pack.meta) meta.textContent = pack.meta;

    const sel = document.getElementById("legalLangSelect");
    if (sel) sel.value = lang;

    let banner = document.getElementById("legalLocaleBanner");
    if (pack.banner) {
      if (!banner) {
        banner = document.createElement("div");
        banner.id = "legalLocaleBanner";
        banner.className = "callout";
        meta?.insertAdjacentElement("afterend", banner);
      }
      banner.textContent = pack.banner;
      banner.style.display = "block";
    } else if (banner) {
      banner.style.display = "none";
    }

    if (pageKey === "guide") {
      const tT = document.getElementById("tabTeacher");
      const tS = document.getElementById("tabStudent");
      if (tT && pack.tabTeacher) tT.textContent = pack.tabTeacher;
      if (tS && pack.tabStudent) tS.textContent = pack.tabStudent;
    }

    const nav = document.querySelector("header nav") || document.querySelector("header");
    if (nav) {
      const privLink = nav.querySelector('a[href*="privacy.html"]');
      const termsLink = nav.querySelector('a[href*="terms.html"]');
      const backLink = nav.querySelector('a[href*="index.html"], a[href*="AdminSystem.html"], a[href="/"]');
      if (privLink && pack.navPrivacy) privLink.textContent = pack.navPrivacy;
      if (termsLink && pack.navTerms) termsLink.textContent = pack.navTerms;
      if (backLink && pack.navBack) backLink.textContent = pack.navBack;
    }

    const sec2bTitle = document.getElementById("sec2bHeading");
    const sec2bList = document.getElementById("sec2bList");
    if (sec2bTitle && pack.sec2bTitle) sec2bTitle.textContent = pack.sec2bTitle;
    if (sec2bList && Array.isArray(pack.sec2bItems)) {
      sec2bList.innerHTML = pack.sec2bItems.map((item) => `<li>${item}</li>`).join("");
    }

    const sec6dTitle = document.getElementById("sec6dHeading");
    const sec6dList = document.getElementById("sec6dList");
    if (sec6dTitle && pack.sec6dTitle) sec6dTitle.textContent = pack.sec6dTitle;
    if (sec6dList && Array.isArray(pack.sec6dItems)) {
      sec6dList.innerHTML = pack.sec6dItems.map((item) => `<li>${item}</li>`).join("");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const p = window.location.pathname.toLowerCase();
    const pageKey = p.includes("terms") ? "terms" : p.includes("privacy") ? "privacy" : "guide";
    const lang = readLang();
    renderSwitcher(pageKey, lang);
    applyLang(pageKey, lang);
  });
})();
