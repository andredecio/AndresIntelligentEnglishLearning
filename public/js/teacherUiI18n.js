// public/js/teacherUiI18n.js
// Lightweight $0.00 Teacher UI language switcher (EN / ไทย / 中文 / العربية)
// Syncs bi-directionally with StudioGuide.js via localStorage("aiLearning_guideLocale")
(function initTeacherUiI18n() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.__aiLearningTeacherI18n) return;

  const LOCALE_KEY = "aiLearning_guideLocale";
  const LOCALE_BY_LANG = { en: "en-GB", th: "th-TH", zh: "zh-CN", ar: "ar-SA" };

  function normalizeLang(raw) {
    const s = String(raw || "").trim().toLowerCase();
    if (s.startsWith("th")) return "th";
    if (s.startsWith("zh") || s.startsWith("cmn") || s.startsWith("yue")) return "zh";
    if (s.startsWith("ar")) return "ar";
    return "en";
  }

  function detectAutoLang() {
    try {
      const langs = Array.isArray(navigator.languages) && navigator.languages.length
        ? navigator.languages
        : [navigator.language || ""];
      for (const l of langs) {
        const s = String(l || "").toLowerCase();
        if (s.startsWith("th")) return "th";
        if (s.startsWith("zh")) return "zh";
        if (s.startsWith("ar")) return "ar";
        if (s.startsWith("en")) return "en";
      }
      const tz = String(Intl.DateTimeFormat().resolvedOptions().timeZone || "");
      if (tz === "Asia/Bangkok") return "th";
      if (/^Asia\/(Shanghai|Chongqing|Harbin|Urumqi|Hong_Kong|Taipei|Macau)/.test(tz)) return "zh";
      if (/^(Asia\/(Riyadh|Dubai|Kuwait|Qatar|Bahrain|Baghdad|Amman|Beirut|Damascus)|Africa\/(Cairo|Casablanca|Algiers|Tunis))/.test(tz)) return "ar";
    } catch (_) {}
    return "en";
  }

  function readSavedLang() {
    try {
      const saved = localStorage.getItem(LOCALE_KEY) || sessionStorage.getItem(LOCALE_KEY);
      if (saved) return normalizeLang(saved);
    } catch (_) {}
    return detectAutoLang();
  }

  const STRINGS = {
    en: {
      // Shared header & footer
      walletPrefix: "Wallet:",
      topUp: "+ Top Up",
      topUpNow: "+ Top Up Now",
      helpMe: "? Help Me",
      hub: "Hub",
      signOut: "Sign Out",
      userGuide: "User Guide",
      terms: "Terms of Service",
      privacy: "Privacy Policy",
      // Index / Sign-in
      signInSub: "Sign in to build English lessons with Inexpensive, Pay-As-You-Go billing",
      continueGoogle: "Continue with Google",
      continueFacebook: "Continue with Facebook",
      orEmailPass: "or Email & Password",
      emailPlaceholder: "Email address",
      emailLabel: "Email",
      passwordLabel: "Password",
      passwordPlaceholder: "Password",
      signInBtn: "Sign In",
      signInEmail: "Sign In with Email",
      createAccount: "Create Account",
      continueGuest: "Continue as Guest",
      // Launch Hub (AdminSystem.html)
      hubHeadline: "Build Your Next English Lesson",
      hubBody: "Create your own custom-built lesson using the latest articles or videos. Choose your own THEME, Learning Point, and Vocabulary, Quiz, Games, and more for an engaging student experience. Monitor and grade student performance on your Google Classroom. From Lesson Planning to Grading, AI Learning eases your workload.",
      createNewLessonCta: "✦ Create New Lesson",
      manageCoursesCta: "Manage Courses & Lessons →",
      // Workspace (ModuleContent.html)
      workspaceSub: "Courses & Lessons Workspace",
      createLessonTop: "✦ Create Lesson",
      yourLessons: "Your Lessons",
      courseRecord: "Course Record",
      prevCourse: "< Prev",
      newCourse: "+ New",
      nextCourse: "Next >",
      noCourseSelected: "No Course Selected",
      browseCourses: "Browse Courses →",
      newCourseBtn: "+ New Course",
      courseTitleLabel: "Title",
      courseTitlePh: "e.g., B1 Everyday English Term 1",
      cefrLevelLabel: "CEFR Level",
      cefrAll: "All",
      descLabel: "Description",
      descPh: "Brief overview of this course…",
      lessonsInsideCourse: "Lessons Inside This Course",
      copyCourse: "⧉ Copy Course",
      deleteCourse: "Delete Course",
      classroomSuffix: "Coursework Assignments)",
      expandBtn: "⤢ Expand",
      backBtn: "← Back",
      searchTitlePh: "Search Title",
      allThemes: "All Themes",
      allLps: "All Learning Points",
      allCefr: "All CEFR",
      sortDate: "Date Created (Newest)",
      sortTitle: "Title (A–Z)",
      sortCefr: "CEFR Level (A1 → C2)",
      // Drawer
      backToList: "← Back to List",
      openStudentLesson: "▶ Open Student Lesson",
      cloneCustomize: "✦ Clone & Customize AI",
      copyLink: "🔗 Copy Link",
      attachCourse: "+ Attach to Course",
      targetVocab: "Target Vocabulary",
      enabledActivities: "Enabled Lesson Activities",
      exportMaterials: "Export Lesson Materials",
      pdfPack: "PDF Pack",
      powerPoint: "PowerPoint",
      googleSlides: "Google Slides",
      classroomGrades: "Google Classroom & Grades",
      postAssignment: "Post Assignment",
      studentSubmissions: "Student Submissions & Voice Quiz",
      deleteLesson: "Delete Lesson"
    },
    th: {
      walletPrefix: "กระเป๋าเงิน:",
      topUp: "+ เติมเงิน",
      topUpNow: "+ เติมเงินเลย",
      helpMe: "? ช่วยฉันที",
      hub: "หน้าหลัก",
      signOut: "ออกจากระบบ",
      userGuide: "คู่มือผู้ใช้",
      terms: "ข้อกำหนดการให้บริการ",
      privacy: "นโยบายความเป็นส่วนตัว",
      signInSub: "เข้าสู่ระบบเพื่อสร้างบทเรียนภาษาอังกฤษแบบจ่ายตามจริงสุดคุ้ม",
      continueGoogle: "ดำเนินการต่อด้วย Google",
      continueFacebook: "ดำเนินการต่อด้วย Facebook",
      orEmailPass: "หรือ อีเมลและรหัสผ่าน",
      emailPlaceholder: "ที่อยู่อีเมล",
      emailLabel: "อีเมล",
      passwordLabel: "รหัสผ่าน",
      passwordPlaceholder: "รหัสผ่าน",
      signInBtn: "เข้าสู่ระบบ",
      signInEmail: "เข้าสู่ระบบด้วยอีเมล",
      createAccount: "สร้างบัญชี",
      continueGuest: "เข้าใช้งานแบบผู้เยี่ยมชม",
      hubHeadline: "สร้างบทเรียนภาษาอังกฤษบทต่อไปของคุณ",
      hubBody: "สร้างบทเรียนเฉพาะตัวจากบทความหรือวิดีโอล่าสุด เลือกหัวข้อ จุดเรียนรู้ คำศัพท์ แบบทดสอบ เกม และกิจกรรมสนุกๆ สำหรับนักเรียน พร้อมติดตามและส่งคะแนนไปยัง Google Classroom ได้ครบจบในที่เดียว",
      createNewLessonCta: "✦ สร้างบทเรียนใหม่",
      manageCoursesCta: "จัดการคอร์สและบทเรียน →",
      workspaceSub: "พื้นที่จัดการคอร์สและบทเรียน",
      createLessonTop: "✦ สร้างบทเรียน",
      yourLessons: "บทเรียนของคุณ",
      courseRecord: "ข้อมูลคอร์ส",
      prevCourse: "< ก่อนหน้า",
      newCourse: "+ ใหม่",
      nextCourse: "ถัดไป >",
      noCourseSelected: "ยังไม่ได้เลือกคอร์ส",
      browseCourses: "ดูคอร์สทั้งหมด →",
      newCourseBtn: "+ สร้างคอร์สใหม่",
      courseTitleLabel: "ชื่อคอร์ส",
      courseTitlePh: "เช่น ภาษาอังกฤษระดับ B1 เทอม 1",
      cefrLevelLabel: "ระดับ CEFR",
      cefrAll: "ทั้งหมด",
      descLabel: "รายละเอียด",
      descPh: "สรุปภาพรวมของคอร์สนี้…",
      lessonsInsideCourse: "บทเรียนในคอร์สนี้",
      copyCourse: "⧉ คัดลอกคอร์ส",
      deleteCourse: "ลบคอร์ส",
      classroomSuffix: "งานในชั้นเรียน)",
      expandBtn: "⤢ ขยายเต็มจอ",
      backBtn: "← ย้อนกลับ",
      searchTitlePh: "ค้นหาชื่อบทเรียน",
      allThemes: "ทุกหัวข้อ",
      allLps: "ทุกจุดเรียนรู้",
      allCefr: "ทุกระดับ CEFR",
      sortDate: "วันที่สร้าง (ใหม่ล่าสุด)",
      sortTitle: "ชื่อบทเรียน (A–Z)",
      sortCefr: "ระดับ CEFR (A1 → C2)",
      backToList: "← กลับไปที่รายการ",
      openStudentLesson: "▶ เปิดบทเรียนนักเรียน",
      cloneCustomize: "✦ คัดลอกและปรับด้วย AI",
      copyLink: "🔗 คัดลอกลิงก์",
      attachCourse: "+ เพิ่มเข้าคอร์ส",
      targetVocab: "คำศัพท์เป้าหมาย",
      enabledActivities: "กิจกรรมที่เปิดใช้งาน",
      exportMaterials: "ส่งออกสื่อการสอน",
      pdfPack: "ชุดไฟล์ PDF",
      powerPoint: "PowerPoint",
      googleSlides: "Google Slides",
      classroomGrades: "Google Classroom และคะแนน",
      postAssignment: "โพสต์งาน",
      studentSubmissions: "งานที่นักเรียนส่งและแบบทดสอบเสียง",
      deleteLesson: "ลบบทเรียน"
    },
    zh: {
      walletPrefix: "钱包：",
      topUp: "+ 充值",
      topUpNow: "+ 立即充值",
      helpMe: "? 帮助",
      hub: "主页",
      signOut: "退出登录",
      userGuide: "用户指南",
      terms: "服务条款",
      privacy: "隐私政策",
      signInSub: "登录以按需低成本创建专属英语互动课程",
      continueGoogle: "使用 Google 登录",
      continueFacebook: "使用 Facebook 登录",
      orEmailPass: "或使用邮箱和密码",
      emailPlaceholder: "电子邮箱",
      emailLabel: "电子邮箱",
      passwordLabel: "密码",
      passwordPlaceholder: "密码",
      signInBtn: "登录",
      signInEmail: "邮箱登录",
      createAccount: "创建账号",
      continueGuest: "以访客身份继续",
      hubHeadline: "打造您的下一堂英语课",
      hubBody: "使用最新文章或视频快速定制专属互动课程。自由选择主题、语法要点、词汇、测验与游戏，并无缝对接 Google Classroom 自动同步学生成绩，大幅减轻备课与批改负担。",
      createNewLessonCta: "✦ 创建新课程",
      manageCoursesCta: "管理课程与教案 →",
      workspaceSub: "课程与教案工作区",
      createLessonTop: "✦ 创建教案",
      yourLessons: "我的教案",
      courseRecord: "课程档案",
      prevCourse: "< 上一个",
      newCourse: "+ 新建",
      nextCourse: "下一个 >",
      noCourseSelected: "未选择课程",
      browseCourses: "浏览课程 →",
      newCourseBtn: "+ 新建课程",
      courseTitleLabel: "标题",
      courseTitlePh: "例如：B1 日常英语第一学期",
      cefrLevelLabel: "CEFR 等级",
      cefrAll: "全部",
      descLabel: "简介",
      descPh: "本课程的简要说明…",
      lessonsInsideCourse: "本课程包含的教案",
      copyCourse: "⧉ 复制课程",
      deleteCourse: "删除课程",
      classroomSuffix: "课堂作业)",
      expandBtn: "⤢ 展开",
      backBtn: "← 返回",
      searchTitlePh: "搜索标题",
      allThemes: "全部主题",
      allLps: "全部知识点",
      allCefr: "全部 CEFR",
      sortDate: "创建时间（最新）",
      sortTitle: "标题（A–Z）",
      sortCefr: "CEFR 等级（A1 → C2）",
      backToList: "← 返回列表",
      openStudentLesson: "▶ 打开学生课堂",
      cloneCustomize: "✦ 复制并用 AI 定制",
      copyLink: "🔗 复制链接",
      attachCourse: "+ 添加到课程",
      targetVocab: "目标词汇",
      enabledActivities: "已启用活动",
      exportMaterials: "导出教学资料",
      pdfPack: "PDF 资料包",
      powerPoint: "PowerPoint",
      googleSlides: "Google Slides",
      classroomGrades: "Google Classroom 与成绩",
      postAssignment: "发布作业",
      studentSubmissions: "学生提交与语音测验",
      deleteLesson: "删除教案"
    },
    ar: {
      walletPrefix: "المحفظة:",
      topUp: "+ شحن",
      topUpNow: "+ اشحن الآن",
      helpMe: "? مساعدة",
      hub: "الرئيسية",
      signOut: "تسجيل الخروج",
      userGuide: "دليل المستخدم",
      terms: "شروط الخدمة",
      privacy: "سياسة الخصوصية",
      signInSub: "سجّل الدخول لإنشاء دروس إنجليزية بتكلفة منخفضة حسب الاستخدام",
      continueGoogle: "المتابعة باستخدام Google",
      continueFacebook: "المتابعة باستخدام Facebook",
      orEmailPass: "أو البريد الإلكتروني وكلمة المرور",
      emailPlaceholder: "البريد الإلكتروني",
      emailLabel: "البريد الإلكتروني",
      passwordLabel: "كلمة المرور",
      passwordPlaceholder: "كلمة المرور",
      signInBtn: "تسجيل الدخول",
      signInEmail: "الدخول بالبريد الإلكتروني",
      createAccount: "إنشاء حساب",
      continueGuest: "المتابعة كضيف",
      hubHeadline: "أنشئ درسك الإنجليزي القادم",
      hubBody: "صمّم درساً مخصصاً من أحدث المقالات أو الفيديوهات. اختر الموضوع والقاعدة اللغوية والمفردات والاختبارات والألعاب التفاعلية، وتابع درجات الطلاب مباشرة على Google Classroom.",
      createNewLessonCta: "✦ إنشاء درس جديد",
      manageCoursesCta: "إدارة الدورات والدروس ←",
      workspaceSub: "مساحة الدورات والدروس",
      createLessonTop: "✦ إنشاء درس",
      yourLessons: "دروسك",
      courseRecord: "سجل الدورة",
      prevCourse: "< السابق",
      newCourse: "+ جديد",
      nextCourse: "التالي >",
      noCourseSelected: "لم يتم اختيار دورة",
      browseCourses: "تصفح الدورات ←",
      newCourseBtn: "+ دورة جديدة",
      courseTitleLabel: "العنوان",
      courseTitlePh: "مثال: الإنجليزية اليومية B1",
      cefrLevelLabel: "مستوى CEFR",
      cefrAll: "الكل",
      descLabel: "الوصف",
      descPh: "نبذة مختصرة عن هذه الدورة…",
      lessonsInsideCourse: "الدروس داخل هذه الدورة",
      copyCourse: "⧉ نسخ الدورة",
      deleteCourse: "حذف الدورة",
      classroomSuffix: "واجبات الفصل)",
      expandBtn: "⤢ توسيع",
      backBtn: "→ رجوع",
      searchTitlePh: "ابحث بالعنوان",
      allThemes: "كل المواضيع",
      allLps: "كل النقاط التعليمية",
      allCefr: "كل مستويات CEFR",
      sortDate: "تاريخ الإنشاء (الأحدث)",
      sortTitle: "العنوان (A–Z)",
      sortCefr: "مستوى CEFR (A1 → C2)",
      backToList: "→ العودة للقائمة",
      openStudentLesson: "▶ فتح درس الطالب",
      cloneCustomize: "✦ نسخ وتخصيص بالذكاء",
      copyLink: "🔗 نسخ الرابط",
      attachCourse: "+ إلحاق بالدورة",
      targetVocab: "المفردات المستهدفة",
      enabledActivities: "الأنشطة المفعّلة",
      exportMaterials: "تصدير مواد الدرس",
      pdfPack: "حزمة PDF",
      powerPoint: "PowerPoint",
      googleSlides: "Google Slides",
      classroomGrades: "Google Classroom والدرجات",
      postAssignment: "نشر الواجب",
      studentSubmissions: "تسليمات الطلاب والاختبار الصوتي",
      deleteLesson: "حذف الدرس"
    }
  };

  let currentLang = readSavedLang();

  function setText(el, text) {
    if (!el || text === undefined) return;
    el.textContent = text;
    if (currentLang === "ar") el.setAttribute("dir", "auto");
    else el.removeAttribute("dir");
  }

  function setWalletPill(btnId, valueId, dict) {
    const btn = document.getElementById(btnId);
    const valEl = document.getElementById(valueId);
    if (!btn || !valEl) return;
    const outerSpan = valEl.parentElement;
    if (outerSpan && outerSpan.firstChild && outerSpan.firstChild.nodeType === 3) {
      outerSpan.firstChild.textContent = `${dict.walletPrefix} `;
    }
    const spans = btn.querySelectorAll(":scope > span");
    if (spans.length >= 2) {
      spans[1].textContent = dict.topUp;
    }
  }

  function applyToPage(langCode) {
    currentLang = normalizeLang(langCode || currentLang);
    const d = STRINGS[currentLang] || STRINGS.en;

    // Sync all mini-Earth language selects on page
    document.querySelectorAll("[data-teacher-lang-select]").forEach((sel) => {
      if (sel.value !== currentLang) sel.value = currentLang;
    });

    // Generic data-i18n attributes (cleanest way for static copy)
    document.querySelectorAll("[data-ti18n]").forEach((el) => {
      const k = el.getAttribute("data-ti18n");
      if (k && d[k] !== undefined) setText(el, d[k]);
    });
    document.querySelectorAll("[data-ti18n-ph]").forEach((el) => {
      const k = el.getAttribute("data-ti18n-ph");
      if (k && d[k] !== undefined) el.setAttribute("placeholder", d[k]);
    });

    // Wallet pills (AdminSystem & ModuleContent)
    setWalletPill("openWalletBtn", "walletBalanceValue", d);
    setWalletPill("studioWalletPill", "studioWalletAmount", d);

    // Toggle Stretch button respects current aria-pressed state
    const stretchBtn = document.getElementById("toggleStretchBtn");
    if (stretchBtn) {
      const isStretched = stretchBtn.getAttribute("aria-pressed") === "true";
      setText(stretchBtn, isStretched ? d.backBtn : d.expandBtn);
    }

    // Filter dropdown default options (preserve selected value)
    const themeOpt = document.querySelector('#lessonThemeFilter option[value="ALL"]');
    if (themeOpt) themeOpt.textContent = d.allThemes;
    const lpOpt = document.querySelector('#lessonLpFilter option[value="ALL"]');
    if (lpOpt) lpOpt.textContent = d.allLps;
    const cefrOpt = document.querySelector('#lessonCefrFilter option[value="ALL"]');
    if (cefrOpt) cefrOpt.textContent = d.allCefr;
    const courseCefrAll = document.querySelector('#courseCefrSelect option[value=""]');
    if (courseCefrAll) courseCefrAll.textContent = d.cefrAll;
    const sortDate = document.querySelector('#lessonSortSelect option[value="date"]');
    if (sortDate) sortDate.textContent = d.sortDate;
    const sortTitle = document.querySelector('#lessonSortSelect option[value="title"]');
    if (sortTitle) sortTitle.textContent = d.sortTitle;
    const sortCefr = document.querySelector('#lessonSortSelect option[value="cefr"]');
    if (sortCefr) sortCefr.textContent = d.sortCefr;
  }

  function setLang(langCode, { broadcast = true } = {}) {
    const code = normalizeLang(langCode);
    const locale = LOCALE_BY_LANG[code] || "en-GB";
    currentLang = code;
    try { localStorage.setItem(LOCALE_KEY, locale); } catch (_) {}
    try { sessionStorage.setItem(LOCALE_KEY, locale); } catch (_) {}
    applyToPage(code);
    if (broadcast) {
      window.dispatchEvent(new CustomEvent("aiLearning:teacherLangChanged", { detail: { lang: code, locale } }));
    }
  }

  function bindControls() {
    document.querySelectorAll("[data-teacher-lang-select]").forEach((sel) => {
      if (sel.dataset.ti18nBound) return;
      sel.dataset.ti18nBound = "1";
      sel.value = currentLang;
      sel.addEventListener("change", () => setLang(sel.value, { broadcast: true }));
    });
    applyToPage(currentLang);
  }

  window.addEventListener("aiLearning:guideLocaleChanged", (ev) => {
    const code = normalizeLang(ev?.detail?.lang || ev?.detail?.locale);
    if (code !== currentLang) {
      applyToPage(code);
    }
  });

  window.__aiLearningTeacherI18n = {
    getLang: () => currentLang,
    setLang,
    applyToPage,
    t: (key) => (STRINGS[currentLang] && STRINGS[currentLang][key]) || STRINGS.en[key] || key
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindControls, { once: true });
  } else {
    bindControls();
  }
})();
