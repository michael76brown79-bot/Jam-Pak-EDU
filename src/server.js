const path = require("path");
const fs   = require("fs");
const crypto = require("crypto");
const express = require("express");

const { questions: seedQuestions } = require("./data/questions");
const { createSession, createRoomCode, shouldAdvanceRound, shouldShowLeaderboard } = require("./core/session");
const { getNextQuestion } = require("./core/quizEngine");
const {
  CROSS_GRADE_REVIEW_NOTE,
  findCrossGradeDuplicateIds,
  applyLegacyQuestionReview
} = require("./core/questionReview");
const { createApprovedSchool, normalizeSchoolRequest } = require("./core/schoolRequests");
const database = require("./core/database");

const app  = express();
const PORT = Number(process.env.PORT) || 3001;
function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}
const SCORE_CORRECT = 15;
const SCORE_INCORRECT = -5;
const OWNER_ACCESS_CODE = String(process.env.OWNER_ACCESS_CODE || "").trim();
const TOKEN_TTL_MS = 1000 * 60 * 60 * 8;
const ROOM_CODE_PATTERN = /^JAM\d{5}$/;
const QUESTION_LIMIT_DEFAULT = 15;
const QUESTION_TIME_LIMIT_MS_DEFAULT = 20000;
const MCQ_LABELS = ["a", "b", "c", "d"];
const RESEND_API_KEY = String(process.env.RESEND_API_KEY || "").trim();
const EMAIL_FROM = String(process.env.EMAIL_FROM || "JamPak EDU <onboarding@resend.dev>").trim();
const APP_BASE_URL = String(process.env.APP_BASE_URL || "http://localhost:3001").replace(/\/$/, "");
const REQUIRE_EMAIL_VERIFICATION = String(process.env.REQUIRE_EMAIL_VERIFICATION || "false").toLowerCase() === "true";
const EMAIL_TOKEN_TTL_MS = 1000 * 60 * 60 * 24;
const RESEND_COOLDOWN_MS = 60 * 1000;

const HIGH_SECONDARY_SCHOOL_NAMES = [
  "Albert Town High","Allman Town Junior High","Alston High","Anchovy High","Annotto Bay High","Ardenne High",
  "Balaclava High","Bellefield High","Belmont Academy","Bishop Gibson High","Black River High","Bog Walk High",
  "Bridgeport High","Brown's Town High","Buff Bay High","Bustamante High","Calabar High","Cambridge High",
  "Campion College","Cedric Titus High","Central High","Charlemont High","Christiana High","Clan Carty High",
  "Clarendon College","Claude McKay High","Convent of Mercy (Alpha)","Cornwall College","Cumberland High",
  "deCarteret College","Denbigh High","Denham Town High","Donald Quarrie High","Dunoon Park Technical",
  "Edith Dalton James High","Edwin Allen High","Eltham High","Excelsior High","Fair Prospect High",
  "Foga Road High","Frome Technical High","Garvey Maceo High","Gaynstead High","Glenmuir High",
  "Glengoffe High","Grange Hill High","Green Island High","Green Pond High","Guy's Hill High",
  "Hampton School","Happy Grove High","Herbert Morrison Technical","Holy Childhood High","Holy Trinity High",
  "Hopewell High","Horace Clarke High","Immaculate Conception High","Innswood High","Iona High","Islington High",
  "Jamaica College","Jonathan Grant High","Jose Marti Technical","Kellits High","Kemps Hill High",
  "Kingston College","Kingston Technical","Knockalva Technical","Knox College","Lacovia High","Lennon High",
  "Lewisville High","Little London High","Maggotty High","Manchester High","Manning's School",
  "Marcus Garvey Technical","Marymount High","May Day High","McGrath High","Meadowbrook High",
  "Merl Grove High","Mile Gully High","Mona High","Montego Bay High","Morant Bay High","Mount Alvernia High",
  "Muschett High","New Forest High","Newell High","Norman Manley High","Old Harbour High",
  "Oracabessa High","Papine High","Paul Bogle High","Pembroke Hall High","Penwood High","Petersfield High",
  "Port Antonio High","Porus High","Robert Lightbourne High","Roger Clarke High","Rusea's High",
  "Saint Jago High","Seaforth High","Spanish Town High","Spot Valley High","St. Andrew High (Girls)",
  "St. Andrew Technical (STATHS)","St. Catherine High","St. Elizabeth Technical (STETHS)","St. George's College",
  "St. Hugh's High","St. James High","St. Mary High","St. Mary Technical","St. Thomas Technical",
  "Steer Town Academy","Sydney Pagon Agricultural","Tacky High","Tarrant High","Tacius Golding High",
  "Thompson Town High","Titchfield High","Tivoli Gardens High","Troy High","Vauxhall High",
  "Vere Technical","Westwood High","Winston Jones High","Wolmer's Boys' School","Wolmer's Girls' School",
  "Yallahs High","York Castle High","Airlie High","Amity Hall Secondary","Apex Academy","Armadale Alternative",
  "Bickersteth Secondary","Bluefields Academy","Broadleaf High","Browns Hall Secondary","Bryan's Bay High",
  "Cascade Secondary","Castleton Secondary","Chetolah Park Junior High","Claverty Cottage Secondary",
  "Dallas Secondary","Devon Secondary","Discovery Bay Secondary","Dundee Secondary","Dynamic Environmental",
  "Ecklemann High","Elite Academy","Enid Bennett High","Evelyn Mitchell Infant & Junior High",
  "Flowery Field Secondary","Font Hill Secondary","Fort George Secondary","Frankfield Primary & Junior High",
  "Garlogie Primary & Junior High","Green Park Primary & Junior High","Gibbs Secondary","Goshen Secondary",
  "Haddo Secondary","Hall's Delight Secondary","Hayes Primary & Junior High","Highgate Secondary",
  "Independence City Junior High","Inswood Secondary","International Secondary","Inverniss Secondary",
  "Jamintel Secondary","Jericho Secondary","JMMB Secondary Institute","John's Hall Secondary",
  "King's Century Academy","Kingston College (Extension)","Kyth Academy","Lashley High","Leanora Secondary",
  "Llandewey Secondary","Lluidas Vale Secondary","Long Bay Secondary","Mavis Bank High","May Pen Junior High",
  "Middlesex High","Minto Secondary","Moores Primary & Junior High","Nain Secondary","National Academy",
  "New Day Primary & Junior High","Northern Technical","Nyah Academy","Osbourne Store Primary & Junior High",
  "Overriver Secondary","Pear Tree Secondary","Pembroke Hall Secondary","Pine Grove Secondary","Point Hill Secondary",
  "Quality Academics","Queensborough High","Rest Primary & Junior High","Richmond Secondary","Rock Secondary",
  "Sanguinetti Secondary","Sligoville Secondary","Southborough Secondary","St. George's Girls Secondary",
  "The Queen's School","Top Hill Secondary","Trinity Secondary","Tyall Secondary","Ultimate Achievement Academy",
  "Unity Secondary","Universal Academy","Urban High","Valiant Academy","Victoria Secondary",
  "Vineyard Town Junior High","Vision Academy","Waltham Secondary","Whitehouse Secondary","Windsor High",
  "Woodside Secondary","Zion Academy","St Hildas Diocesan High School"
];

const PRIMARY_PREP_SCHOOL_NAMES = [
  "Allman Town Primary","Alva Primary","Avalon Preparatory","Avondale Prep","Balaclava Primary","Barbary Hall Primary",
  "Belair Prep","Black River Primary","Blake's Prep","Mona Prep","Brampton Primary","Broadleaf Primary",
  "Brown's Town Primary","Bull Savannah Primary","Burnt Savannah Primary","Camperdown Primary","Carron Hall Primary",
  "Castor Elementary","Central Branch Primary","Clan Carthy Primary","Clarendon Prep","Corinaldi Avenue Primary",
  "Craighead Primary","Cross Primary","Cumberland Primary","Dalvey Primary","Darliston Primary","Denbigh Primary",
  "Discovery Bay All-Age","Duhaney Park Primary","Easington Primary","Ebenezer Primary","Elletson Primary",
  "Emmanuel Christian Academy","Ensom City Primary","Fairfield Primary","Fletcher's Land Primary",
  "Frankfield Primary","Franklin Town Primary","Friendship Primary","Gimme-Me-Bit Primary","Glengoffe Primary",
  "Golden Spring Primary","Gordon Town Primary","Greenvale Primary","Half Way Tree Primary","Harbour View Primary",
  "Highholborn Street Primary","Hope Primary","Howard Prep","Ilan Prep","Independence City Primary",
  "Innisair Elementary","International Prep","Islington Primary","Jack's River Primary","Jericho Primary",
  "Jessie Ripoll Primary","John Rollins Success Primary","Jones Town Primary","Kellits Primary","Kensington Primary",
  "King's Gate Prep","Kingston Parish Church Primary","Knights Prep","Lanaman Prep","Lyssons Primary","Liberty Prep",
  "Linstead Primary","Little London Primary","Luke Lane Primary","Mandeville Primary","Maxfield Park Primary",
  "May Pen Primary","McAuley Primary","Meadowbrook Prep","Mico Practising Primary","Mile Gully Primary",
  "Milk River Primary","Mizpah Primary","Morant Bay Primary","Naggo Head Primary","New Day Primary",
  "New Providence Primary","New Testament Prep","Norman Gardens Primary","Oasis Prep","Old Harbour Primary",
  "Oracabessa Primary","Osborn Store Primary","Our Lady of the Angels Prep","Plowden Primary","Port Antonio Primary",
  "Portmore Missionary Prep","Porus Primary","Primrose Prep","Queen's Prep","Quickstep Primary","Race Course Primary",
  "Rollington Town Primary","Runaway Bay Primary","Sanguinetti Primary","Santa Cruz Primary","Savanna-la-Mar Primary",
  "Shortwood Practising","Spanish Town Primary","St. Aloysius Primary","St. Andrew Prep","St. George's Prep",
  "St. Jago Prep","St. John the Baptist Primary","St. Jude's Primary","St. Mary's Prep",
  "St. Peter and Paul Prep","Stella Maris Prep","Swallowfield Primary","Tarrant Primary","Thompson Town Primary",
  "Titchfield Primary","Tivoli Gardens Primary","Trench Town Primary","Unity Primary","Upper Rock Spring Primary",
  "Vaz Prep","Victoria Jubilee Primary","Villa Prep","Wakefield Primary","Waltham Park Primary","Wesley Prep",
  "Whitfield Primary","Windward Road Primary","Yallahs Primary","York Castle Primary","Zion Hill Primary",
  "Angels Primary","Ascot Primary","Bartons Primary","Bellas Gate Primary","Belmont Park Primary",
  "Bermaddy Primary","Berry Hill Primary and Infant","Berwick Primary","Bois Content Primary",
  "Bonnett Primary and Infant","Braeton Primary & Junior High","Bridgeport Primary","Browns Hall Primary",
  "Cassava River Primary and Infant","Cedar Valley Primary and Infant","Crescent Primary","Davis Primary",
  "Eccleston Primary","Eltham Park Primary","Ewarton Primary","Garden Hill Primary and Infant","Gibraltar Primary",
  "Ginger Ridge Primary","Good Hope Primary","Grateful Hill Primary","Greater Portmore Primary",
  "Gregory Park Primary","Guanaboa Vale Primary","Harewood Primary","Harkers Hall Primary","Highgate Primary",
  "Horizon Park Primary","Innswood Primary","Juan de Bolas Primary","Lluidas Vale Primary","Macca Tree Primary",
  "Morris Hall Primary","Mount Hermon Primary","Mount Industry Primary","Mount Rosser Primary & Infant",
  "Paul Mountain Primary","Pear Tree Grove Primary","Point Hill Primary","Polly Ground Primary","Portsmouth Primary",
  "Red Ground Primary","Rio Magno Primary","Seafield Primary","Sligoville Primary","Southborough Primary",
  "St. Catherine Primary","St. John's Primary","Time and Patience Primary","Top Jackson Primary and Infant",
  "Troja Primary","Tulloch Primary","Tydixon Primary and Infant","Victoria Primary","Waterford Primary",
  "Watermount Primary"
];

function buildDefaultSchools() {
  const map = new Map();

  const add = (name, level) => {
    const cleanName = String(name || "").trim();
    if (!cleanName) return;
    const key = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const existing = map.get(key);
    if (existing) {
      if (existing.level !== level) existing.level = "both";
      return;
    }
    map.set(key, {
      schoolId: `sch_${key.replace(/\s+/g, "_")}`,
      name: cleanName,
      parish: "Jamaica",
      level
    });
  };

  HIGH_SECONDARY_SCHOOL_NAMES.forEach((name) => add(name, "high"));
  PRIMARY_PREP_SCHOOL_NAMES.forEach((name) => add(name, "primary"));

  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const DEFAULT_JAMAICAN_SCHOOLS = buildDefaultSchools();

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: false, limit: "10kb" }));

const publicDir      = path.join(__dirname, "..", "public");
const bankFile       = path.join(__dirname, "data", "question-bank.json");
const accessFile     = path.join(__dirname, "data", "access-control.json");

app.use(express.static(publicDir));
app.get("/", (_req, res) => res.sendFile(path.join(publicDir, "index.html")));

// -- Load question bank from disk, fall back to seed ---------
function loadBank() {
  if (fs.existsSync(bankFile)) {
    try {
      const saved = JSON.parse(fs.readFileSync(bankFile, "utf8"));
      if (Array.isArray(saved) && saved.length) {
        console.log(`Loaded ${saved.length} questions from disk.`);
        return applyLegacyQuestionReview(saved);
      }
    } catch (e) {
      console.warn("Could not parse question-bank.json, using seed.", e.message);
    }
  }
  console.log(`Using ${seedQuestions.length} seed questions.`);
  return applyLegacyQuestionReview(seedQuestions);
}

function saveBank(bank) {
  try {
    fs.writeFileSync(bankFile, JSON.stringify(bank, null, 2), "utf8");
  } catch (e) {
    console.error("Failed to save question bank:", e.message);
  }
}

let questionBank = loadBank();

function hashSecret(secret) {
  return crypto.createHash("sha256").update(String(secret || "")).digest("hex");
}

function loadAccessControl(source) {
  if (source && typeof source === "object") {
    return {
      ownerCodeHash: typeof source.ownerCodeHash === "string" ? source.ownerCodeHash : "",
      teachers: Array.isArray(source.teachers) ? source.teachers : [],
      students: Array.isArray(source.students) ? source.students : [],
      schools: Array.isArray(source.schools) && source.schools.length ? source.schools : [...DEFAULT_JAMAICAN_SCHOOLS],
      schoolRequests: Array.isArray(source.schoolRequests) ? source.schoolRequests : [],
      classes: Array.isArray(source.classes) ? source.classes : [],
      quizzes: Array.isArray(source.quizzes) ? source.quizzes : [],
      assignments: Array.isArray(source.assignments) ? source.assignments : [],
      manualReviews: Array.isArray(source.manualReviews) ? source.manualReviews : []
    };
  }
  if (fs.existsSync(accessFile)) {
    try {
      const saved = JSON.parse(fs.readFileSync(accessFile, "utf8"));
      return {
        ownerCodeHash: typeof saved.ownerCodeHash === "string" ? saved.ownerCodeHash : "",
        teachers: Array.isArray(saved.teachers) ? saved.teachers : [],
        students: Array.isArray(saved.students) ? saved.students : [],
        schools: Array.isArray(saved.schools) && saved.schools.length ? saved.schools : [...DEFAULT_JAMAICAN_SCHOOLS],
        schoolRequests: Array.isArray(saved.schoolRequests) ? saved.schoolRequests : [],
        classes: Array.isArray(saved.classes) ? saved.classes : [],
        quizzes: Array.isArray(saved.quizzes) ? saved.quizzes : [],
        assignments: Array.isArray(saved.assignments) ? saved.assignments : [],
        manualReviews: Array.isArray(saved.manualReviews) ? saved.manualReviews : []
      };
    } catch (e) {
      console.warn("Could not parse access-control.json, using empty defaults.", e.message);
    }
  }
  return {
    ownerCodeHash: "",
    teachers: [],
    students: [],
    schools: [...DEFAULT_JAMAICAN_SCHOOLS],
    schoolRequests: [],
    classes: [],
    quizzes: [],
    assignments: [],
    manualReviews: []
  };
}

async function saveAccessControl(data) {
  if (database.isConfigured()) {
    await database.saveApplicationState(data);
    return;
  }
  try {
    fs.writeFileSync(accessFile, JSON.stringify(data, null, 2), "utf8");
  } catch (e) {
    throw new Error(`Failed to save access control data: ${e.message}`, { cause: e });
  }
}

const accessControl = loadAccessControl();
if (!Array.isArray(accessControl.schools) || !accessControl.schools.length) {
  accessControl.schools = [...DEFAULT_JAMAICAN_SCHOOLS];
}
if (!Array.isArray(accessControl.students)) {
  accessControl.students = [];
}
if (!Array.isArray(accessControl.assignments)) {
  accessControl.assignments = [];
}
accessControl.students.forEach((student) => {
  if (!Array.isArray(student.memberships)) student.memberships = normalizeStudentMemberships(student);
});
accessControl.classes.forEach((teacherClass) => {
  if (!teacherClass.classCode) teacherClass.classCode = createClassCode(teacherClass.gradeBand);
});
const authSessions = new Map();
const verificationResends = new Map();
const passwordResetRequests = new Map();
const localQuizResults = [];

const sessions    = new Map();
const roomToSession = new Map();

function createPlayer({ name, avatarId }) {
  const nickname = String(name || "").trim().replace(/\s+/g, " ").slice(0, 24) || "Player";
  return {
    playerId: `p_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
    name: nickname,
    avatarId: String(avatarId || "pulse").trim(),
    score: 0,
    questionsAnswered: 0,
    correctAnswers: 0,
    joinedAt: Date.now()
  };
}

function getRequestToken(req) {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) return authHeader.slice(7).trim();
  if (req.body && typeof req.body.accessToken === "string") return req.body.accessToken.trim();
  if (req.query && typeof req.query.accessToken === "string") return req.query.accessToken.trim();
  return "";
}

function issueToken(payload) {
  const token = crypto.randomBytes(24).toString("hex");
  authSessions.set(token, { ...payload, expiresAt: Date.now() + TOKEN_TTL_MS });
  return token;
}

function createEmailVerification(account) {
  const rawToken = crypto.randomBytes(32).toString("hex");
  account.emailVerificationTokenHash = hashSecret(rawToken);
  account.emailVerificationExpiresAt = Date.now() + EMAIL_TOKEN_TTL_MS;
  return rawToken;
}

async function sendVerificationEmail(account, role, rawToken) {
  if (!RESEND_API_KEY) return false;
  const verifyUrl = `${APP_BASE_URL}/api/auth/verify-email?role=${encodeURIComponent(role)}&id=${encodeURIComponent(account.teacherId || account.studentId)}&token=${rawToken}`;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: [account.email],
      subject: "Verify your JamPak EDU account",
      html: `<p>Hello ${account.name},</p><p>Thanks for joining JamPak EDU. Verify your email address to finish setting up your account.</p><p><a href="${verifyUrl}">Verify my email address</a></p><p>This link expires in 24 hours.</p>`
    })
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Email provider error: ${detail.slice(0, 300)}`);
  }
  return true;
}

async function sendPasswordResetEmail(account, role, rawToken) {
  if (!RESEND_API_KEY) return false;
  const resetUrl = `${APP_BASE_URL}/api/auth/reset-password?role=${encodeURIComponent(role)}&id=${encodeURIComponent(account.teacherId || account.studentId)}&token=${encodeURIComponent(rawToken)}`;
  const safeName = String(account.name || "Jam-Pak EDU user").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[character]);
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: [account.email],
      subject: "Reset your Jam-Pak EDU password",
      html: `<p>Hello ${safeName},</p><p>We received a request to reset your Jam-Pak EDU password. Use the link below to choose a new password. This link expires in one hour.</p><p><a href="${resetUrl}">Reset my password</a></p><p>If you did not request this, you can ignore this email.</p>`
    })
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Email provider error: ${detail.slice(0, 300)}`);
  }
  return true;
}

function emailVerificationRequired(account) {
  return REQUIRE_EMAIL_VERIFICATION && !account.emailVerifiedAt;
}

function getAuthContext(req) {
  const token = getRequestToken(req);
  if (!token) return null;
  const session = authSessions.get(token);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    authSessions.delete(token);
    return null;
  }
  return session;
}

function requireAuth(req, res) {
  const auth = getAuthContext(req);
  if (!auth) {
    res.status(401).json({ error: "Unauthorized. Please sign in." });
    return null;
  }
  return auth;
}

function requireRole(req, res, roles) {
  const auth = requireAuth(req, res);
  if (!auth) return null;
  if (!roles.includes(auth.role)) {
    res.status(403).json({ error: "Forbidden. Insufficient role." });
    return null;
  }
  return auth;
}

function leaderboardFor(session) {
  return [...(session.players || [])]
    .sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt)
    .map((player) => ({
      playerId: player.playerId,
      name: player.name,
      avatarId: player.avatarId,
      score: player.score
    }));
}

async function persistSessionResults(session) {
  if (session.resultsPersisted) return;
  if (session.mode === "teacher_host") {
    session.resultsPersisted = true;
    return;
  }
  const results = (session.players || [])
    .filter((player) => player.questionsAnswered > 0)
    .map((player) => ({
      sessionId: session.sessionId,
      playerId: player.playerId,
      nickname: player.name,
      gradeBand: String(session.filters.gradeBand),
      subject: String(session.filters.subject),
      score: player.score,
      questionsAnswered: player.questionsAnswered,
      correctAnswers: player.correctAnswers
    }));

  if (database.isConfigured()) {
    await database.recordResults(results);
  } else {
    for (const result of results) {
      if (!localQuizResults.some((existing) => existing.sessionId === result.sessionId && existing.playerId === result.playerId)) {
        localQuizResults.push({ ...result, completedAt: new Date() });
      }
    }
  }
  session.resultsPersisted = true;
}

function publicLeaderboard(results) {
  return results.map((result, index) => ({
    rank: index + 1,
    nickname: result.nickname,
    gradeBand: result.gradeBand,
    subject: result.subject,
    score: result.score,
    questionsAnswered: result.questionsAnswered,
    correctAnswers: result.correctAnswers,
    completedAt: result.completedAt
  }));
}

function normalizeQuestion(q, i) {
  const type = (q.type || "mcq").toLowerCase();
  return {
    id:              q.id || `q_${Date.now()}_${i}_${Math.random().toString(36).slice(2)}`,
    gradeBand:       String(q.gradeBand || "3").trim(),
    subject:         String(q.subject   || "General").trim(),
    category:        String(q.category  || q.subject || "General").trim(),
    difficulty:      q.difficulty || "easy",
    type,
    prompt:          q.prompt || "Untitled question",
    options:         Array.isArray(q.options) ? q.options : [],
    correctOptionId: q.correctOptionId || null,
    correctBoolean:  typeof q.correctBoolean === "boolean" ? q.correctBoolean : null,
    acceptableAnswers: Array.isArray(q.acceptableAnswers) ? q.acceptableAnswers : [],
    explanation:     q.explanation || "",
    reviewStatus:    q.reviewStatus || "pending",
    reviewNote:      q.reviewNote || "",
    authorRole:      q.authorRole || null,
    authorTeacherId: q.authorTeacherId || null,
    sourceReference: q.sourceReference || null
  };
}

function listTeacherClasses(teacherId) {
  return accessControl.classes.filter((cls) => cls.teacherId === teacherId).map((cls) => ({
    ...cls,
    studentCount: Array.isArray(cls.students) ? cls.students.length : 0
  }));
}

function listTeacherQuizzes(teacherId) {
  return accessControl.quizzes.filter((quiz) => quiz.teacherId === teacherId);
}

function listTeacherAssignments(teacherId) {
  return accessControl.assignments.filter((assignment) => assignment.teacherId === teacherId);
}

function classCodeExists(classCode) {
  return accessControl.classes.some((item) => item.classCode === classCode);
}

function createClassCode(gradeBand) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const grade = String(gradeBand || "X").replace(/[^0-9A-Z]/gi, "").slice(0, 3).toUpperCase() || "X";
    const code = `JPK-${grade}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    if (!classCodeExists(code)) return code;
  }
  throw new Error("Could not create a unique class code");
}

function normalizeStudentMemberships(student) {
  if (Array.isArray(student.memberships)) return student.memberships;
  if (student.teacherId || student.classId) {
    return [{
      teacherId: student.teacherId || null,
      classId: student.classId || null,
      joinedAt: student.createdAt || Date.now()
    }];
  }
  return [];
}

function publicStudent(student) {
  return {
    studentId: student.studentId,
    name: student.name,
    email: student.email,
    schoolId: student.schoolId,
    teacherId: student.teacherId || null,
    classId: student.classId || null,
    gradeLevel: student.gradeLevel || null,
    memberships: normalizeStudentMemberships(student)
  };
}

function normalizeFreeText(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

function findSchoolById(schoolId) {
  return accessControl.schools.find((school) => school.schoolId === schoolId) || null;
}

function normalizeSchoolLevel(level) {
  const value = String(level || "").trim().toLowerCase();
  if (value === "high" || value === "secondary") return "high";
  if (value === "primary") return "primary";
  if (value === "both") return "both";
  return "";
}

function schoolSupportsLevel(school, level) {
  const requested = normalizeSchoolLevel(level);
  if (!requested) return true;
  const schoolLevel = normalizeSchoolLevel(school.level || "");
  if (!schoolLevel) return true;
  if (schoolLevel === "both") return true;
  return schoolLevel === requested;
}

function teacherSupportsLevel(teacher, level) {
  const requested = normalizeSchoolLevel(level);
  if (!requested) return true;
  const teacherLevel = normalizeSchoolLevel(teacher.teachingLevel || "both") || "both";
  if (teacherLevel === "both") return true;
  return teacherLevel === requested;
}

function learningLevelFromGrade(gradeLevel) {
  const grade = Number(String(gradeLevel || "").trim());
  if (!Number.isFinite(grade)) return "";
  return grade <= 6 ? "primary" : "high";
}

function isPrimaryTeacherByName(name) {
  const text = normalizeFreeText(name);
  return text.includes("primary") || text.includes("prep") || text.includes("preparatory") || text.includes("infant") || text.includes("elementary");
}

function isHighTeacherByName(name) {
  const text = normalizeFreeText(name);
  return text.includes("high") || text.includes("college") || text.includes("secondary") || text.includes("technical") || text.includes("academy") || text.includes("junior high");
}

function inferTeacherLevelFromSchool(school) {
  if (!school || !school.name) return "both";
  const primary = isPrimaryTeacherByName(school.name);
  const high = isHighTeacherByName(school.name);
  if (primary && high) return "both";
  if (primary) return "primary";
  if (high) return "high";
  return normalizeSchoolLevel(school.level) || "both";
}

function normalizeSchoolCatalog(schools) {
  const map = new Map();
  const normalizeName = (name) => String(name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const mergeLevel = (left, right) => {
    const first = normalizeSchoolLevel(left || "");
    const second = normalizeSchoolLevel(right || "");
    if (!first) return second || "";
    if (!second) return first;
    if (first === second) return first;
    return "both";
  };

  DEFAULT_JAMAICAN_SCHOOLS.forEach((school) => {
    const key = normalizeName(school.name);
    if (!key) return;
    map.set(key, {
      schoolId: school.schoolId,
      name: school.name,
      parish: school.parish || "Jamaica",
      level: normalizeSchoolLevel(school.level || "") || inferTeacherLevelFromSchool(school)
    });
  });

  (Array.isArray(schools) ? schools : []).forEach((school) => {
    const name = String(school?.name || "").trim();
    if (!name) return;
    const key = normalizeName(name);
    if (!key) return;

    const existing = map.get(key);
    const inferredLevel = inferTeacherLevelFromSchool({ name, level: school?.level || "" });
    const providedLevel = normalizeSchoolLevel(school?.level || "") || inferredLevel;
    if (!existing) {
      map.set(key, {
        schoolId: String(school?.schoolId || `sch_${key.replace(/\s+/g, "_")}`),
        name,
        parish: String(school?.parish || "Jamaica"),
        level: providedLevel || "both"
      });
      return;
    }

    existing.level = mergeLevel(existing.level, providedLevel) || existing.level || "both";
    if (school?.schoolId && !String(existing.schoolId || "").trim()) existing.schoolId = String(school.schoolId);
    if (school?.parish && String(existing.parish || "").trim() === "Jamaica") existing.parish = String(school.parish);
    if (name.length > existing.name.length) existing.name = name;
    map.set(key, existing);
  });

  return [...map.values()].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
}

function normalizeTeacherProfiles(teachers, schools) {
  const schoolMap = new Map((Array.isArray(schools) ? schools : []).map((school) => [school.schoolId, school]));
  return (Array.isArray(teachers) ? teachers : []).map((teacher) => {
    const school = schoolMap.get(teacher.schoolId) || null;
    const normalizedLevel = normalizeSchoolLevel(teacher.teachingLevel || "") || inferTeacherLevelFromSchool(school || { name: teacher.name || "", level: "" });
    return { ...teacher, teachingLevel: normalizedLevel || "both" };
  });
}

{
  accessControl.schools = normalizeSchoolCatalog(accessControl.schools);
  accessControl.teachers = normalizeTeacherProfiles(accessControl.teachers, accessControl.schools);
}

function isOwnerCodeConfigured() {
  return Boolean(OWNER_ACCESS_CODE || accessControl.ownerCodeHash);
}

function verifyOwnerCode(accessCode) {
  if (OWNER_ACCESS_CODE) return String(accessCode) === OWNER_ACCESS_CODE;
  if (accessControl.ownerCodeHash) return hashSecret(accessCode) === accessControl.ownerCodeHash;
  return false;
}

function isLocalRequest(req) {
  const ip = String(req.ip || req.connection?.remoteAddress || "");
  return ip === "::1" || ip === "127.0.0.1" || ip.endsWith("::ffff:127.0.0.1");
}

function createUniqueRoomCode() {
  for (let i = 0; i < 25; i++) {
    const roomCode = createRoomCode();
    if (!roomToSession.has(roomCode)) return roomCode;
  }
  throw new Error("Could not create a unique room code");
}

function shuffleOptions(options) {
  const list = Array.isArray(options) ? [...options] : [];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
  return list;
}

function isMultiplayerSession(session) {
  return session.mode === "host" || session.mode === "teacher_host";
}

function buildRoundQuestion(question) {
  const type = question.type || "mcq";
  if (type !== "mcq") {
    return {
      question: { id: question.id, type, prompt: question.prompt, options: question.options || [] },
      correctOptionId: question.correctOptionId || null
    };
  }

  const shuffled = shuffleOptions(question.options || []);
  const labeled = shuffled.map((option, index) => ({
    id: MCQ_LABELS[index] || String.fromCharCode(97 + index),
    text: option.text
  }));

  let correctOptionId = null;
  const originalCorrectIndex = shuffled.findIndex((option) => option.id === question.correctOptionId);
  if (originalCorrectIndex >= 0) {
    correctOptionId = MCQ_LABELS[originalCorrectIndex] || null;
  }

  return {
    question: { id: question.id, type, prompt: question.prompt, options: labeled },
    correctOptionId
  };
}

function createRoundForSession(session, bank) {
  const limit = Number(session.questionLimit || QUESTION_LIMIT_DEFAULT);
  if ((session.askedQuestionIds || []).length >= limit) return null;

  const question = getNextQuestion(session, bank.filter((item) => item.reviewStatus === "approved"));
  if (!question) return null;

  const round = buildRoundQuestion(question);
  const now = Date.now();
  session.currentRound = {
    questionId: question.id,
    question: round.question,
    type: round.question.type,
    prompt: round.question.prompt,
    correctOptionId: round.correctOptionId,
    startedAt: now,
    deadlineAt: now + Number(session.questionTimeLimitMs || QUESTION_TIME_LIMIT_MS_DEFAULT),
    answeredPlayerIds: [],
    questionNumber: (session.askedQuestionIds || []).length
  };
  return session.currentRound;
}

function roundProgress(session) {
  const round = session.currentRound;
  if (!round) return null;
  const totalPlayers = Math.max(1, (session.players || []).length);
  const answeredCount = (round.answeredPlayerIds || []).length;
  const timedOut = Date.now() >= round.deadlineAt;
  const everyoneAnswered = answeredCount >= totalPlayers;
  const secondsLeft = Math.max(0, Math.ceil((round.deadlineAt - Date.now()) / 1000));
  return { totalPlayers, answeredCount, timedOut, everyoneAnswered, secondsLeft };
}

app.get("/api/health", (_req, res) => {
  const subjects = [...new Set(questionBank.map(q => q.subject))];
  const grades   = [...new Set(questionBank.map(q => q.gradeBand))];
  res.json({ ok: true, port: PORT, questions: questionBank.length, subjects, grades });
});

// -- Access / Auth --------------------------------------------
app.get("/api/auth/owner/status", (_req, res) => {
  return res.json({
    configured: isOwnerCodeConfigured(),
    envManaged: Boolean(OWNER_ACCESS_CODE)
  });
});

app.get("/api/schools", (req, res) => {
  const parish = String(req.query.parish || "").trim().toLowerCase();
  const search = normalizeFreeText(req.query.search || "");
  const level = normalizeSchoolLevel(req.query.level || "");

  const schools = accessControl.schools
    .filter((school) => {
      if (parish && String(school.parish || "").trim().toLowerCase() !== parish) return false;
      if (!schoolSupportsLevel(school, level)) return false;
      if (!search) return true;
      const haystack = normalizeFreeText(`${school.name} ${school.parish} ${school.level || ""}`);
      return haystack.includes(search);
    })
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));

  return res.json({ schools });
});

app.post("/api/school-requests", asyncRoute(async (req, res) => {
  const result = normalizeSchoolRequest(req.body, {
    schools: accessControl.schools,
    requests: accessControl.schoolRequests
  });
  if (result.error) return res.status(400).json({ error: result.error });

  accessControl.schoolRequests.push(result.request);
  try {
    await saveAccessControl(accessControl);
  } catch (error) {
    accessControl.schoolRequests = accessControl.schoolRequests.filter((item) => item.requestId !== result.request.requestId);
    throw error;
  }
  return res.status(202).json({
    ok: true,
    message: "Request received. The school will not appear in sign-up until the owner verifies and approves it."
  });
}));

app.get("/api/owner/school-requests", (req, res) => {
  const auth = requireRole(req, res, ["owner"]);
  if (!auth) return;
  const requests = accessControl.schoolRequests
    .filter((request) => request.status === "pending")
    .sort((a, b) => a.createdAt - b.createdAt);
  return res.json({ requests });
});

app.get("/api/owner/teacher-requests", (req, res) => {
  const auth = requireRole(req, res, ["owner"]);
  if (!auth) return;
  const requests = accessControl.teachers
    .filter((teacher) => teacher.approvalStatus === "pending")
    .map((teacher) => ({
      teacherId: teacher.teacherId,
      name: teacher.name,
      email: teacher.email,
      schoolName: findSchoolById(teacher.schoolId)?.name || "School not found",
      schoolId: teacher.schoolId,
      teachingLevel: teacher.teachingLevel,
      createdAt: teacher.createdAt,
      emailVerifiedAt: teacher.emailVerifiedAt || null
    }))
    .sort((a, b) => a.createdAt - b.createdAt);
  return res.json({ requests });
});

app.post("/api/owner/teachers/:teacherId/review", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["owner"]);
  if (!auth) return;
  const status = String(req.body?.status || "");
  if (!["approved", "rejected"].includes(status)) {
    return res.status(400).json({ error: "Choose approved or rejected." });
  }
  const teacherIndex = accessControl.teachers.findIndex((teacher) =>
    teacher.teacherId === req.params.teacherId && teacher.approvalStatus === "pending"
  );
  if (teacherIndex < 0) return res.status(404).json({ error: "Pending teacher request not found." });

  const [teacher] = accessControl.teachers.splice(teacherIndex, 1);
  if (status === "approved") {
    teacher.approvalStatus = "approved";
    teacher.approvedAt = Date.now();
    accessControl.teachers.push(teacher);
  }
  try {
    await saveAccessControl(accessControl);
  } catch (error) {
    accessControl.teachers = accessControl.teachers.filter((item) => item.teacherId !== teacher.teacherId);
    accessControl.teachers.splice(teacherIndex, 0, teacher);
    throw error;
  }
  return res.json({ ok: true, status });
}));

app.post("/api/owner/school-requests/:requestId/review", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["owner"]);
  if (!auth) return;
  const status = String(req.body?.status || "");
  if (!["approved", "rejected"].includes(status)) {
    return res.status(400).json({ error: "Choose approved or rejected." });
  }
  const request = accessControl.schoolRequests.find((item) =>
    item.requestId === req.params.requestId && item.status === "pending"
  );
  if (!request) return res.status(404).json({ error: "Pending school request not found." });

  let approvedSchool = null;
  if (status === "approved") {
    const result = createApprovedSchool(request, accessControl.schools);
    if (result.error) return res.status(409).json({ error: result.error });
    approvedSchool = result.school;
  }

  const previousStatus = request.status;
  request.status = status;
  request.reviewedAt = Date.now();
  if (approvedSchool) accessControl.schools.push(approvedSchool);
  try {
    await saveAccessControl(accessControl);
  } catch (error) {
    request.status = previousStatus;
    delete request.reviewedAt;
    if (approvedSchool) {
      accessControl.schools = accessControl.schools.filter((school) => school.schoolId !== approvedSchool.schoolId);
    }
    throw error;
  }
  return res.json({ ok: true, status, school: approvedSchool });
}));

app.get("/api/schools/:schoolId/teachers", (req, res) => {
  const school = findSchoolById(req.params.schoolId);
  if (!school) return res.status(404).json({ error: "School not found" });

  const teachingLevel = normalizeSchoolLevel(req.query.teachingLevel || "");

  const teachers = accessControl.teachers
    .filter((teacher) => teacher.schoolId === school.schoolId)
    .filter((teacher) => teacherSupportsLevel(teacher, teachingLevel))
    .map((teacher) => ({
      teacherId: teacher.teacherId,
      name: teacher.name,
      schoolId: teacher.schoolId,
      teachingLevel: normalizeSchoolLevel(teacher.teachingLevel || "both") || "both"
    }))
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));

  return res.json({ school, teachers });
});

app.get("/api/teachers/:teacherId/classes/public", (req, res) => {
  const teacherId = String(req.params.teacherId || "").trim();
  if (!teacherId) return res.status(400).json({ error: "teacherId is required" });

  const classes = accessControl.classes
    .filter((cls) => cls.teacherId === teacherId)
    .map((cls) => ({ classId: cls.classId, className: cls.className, createdAt: cls.createdAt }));

  return res.json({ classes });
});

app.post("/api/auth/owner/setup", asyncRoute(async (req, res) => {
  if (OWNER_ACCESS_CODE) {
    return res.status(409).json({ error: "Owner access code is managed by OWNER_ACCESS_CODE environment variable." });
  }
  if (accessControl.ownerCodeHash) {
    return res.status(409).json({ error: "Owner access code is already configured." });
  }
  if (!isLocalRequest(req)) {
    return res.status(403).json({ error: "Owner setup is only allowed from localhost." });
  }
  const { accessCode } = req.body || {};
  const code = String(accessCode || "").trim();
  if (code.length < 12) {
    return res.status(400).json({ error: "Owner access code must be at least 12 characters." });
  }
  accessControl.ownerCodeHash = hashSecret(code);
  await saveAccessControl(accessControl);
  return res.json({ ok: true, configured: true });
}));

app.post("/api/auth/owner/login", (req, res) => {
  const { accessCode } = req.body || {};
  if (!accessCode) return res.status(400).json({ error: "accessCode is required" });
  if (!isOwnerCodeConfigured()) {
    return res.status(409).json({ error: "Owner access code is not set yet. Complete setup first." });
  }
  if (!verifyOwnerCode(accessCode)) {
    return res.status(401).json({ error: "Invalid owner access code" });
  }
  const accessToken = issueToken({ role: "owner", owner: true });
  return res.json({ ok: true, role: "owner", accessToken });
});

app.post("/api/auth/teacher/register", asyncRoute(async (req, res) => {
  const { name, email, password, schoolId, teachingLevel } = req.body || {};
  if (!name || !email || !password || !schoolId) {
    return res.status(400).json({ error: "name, email, password and schoolId are required" });
  }
  if (String(password).length < 8) {
    return res.status(400).json({ error: "Password must be at least 8 characters." });
  }
  if (REQUIRE_EMAIL_VERIFICATION && !RESEND_API_KEY) {
    return res.status(503).json({ error: "Email verification is enabled but the email service is not configured." });
  }

  const school = findSchoolById(String(schoolId).trim());
  if (!school) return res.status(404).json({ error: "Selected school was not found" });

  const normalizedEmail = String(email).trim().toLowerCase();
  if (accessControl.teachers.some((item) => item.email.toLowerCase() === normalizedEmail)) {
    return res.status(409).json({ error: "Teacher email already exists" });
  }

  const normalizedTeachingLevel = normalizeSchoolLevel(teachingLevel) || inferTeacherLevelFromSchool(school);

  const teacher = {
    teacherId: `t_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
    name: String(name).trim(),
    email: normalizedEmail,
    schoolId: school.schoolId,
    teachingLevel: normalizedTeachingLevel,
    passwordHash: hashSecret(password),
    approvalStatus: "pending",
    createdAt: Date.now()
  };
  const verificationToken = createEmailVerification(teacher);
  accessControl.teachers.push(teacher);
  await saveAccessControl(accessControl);

  let emailSent = false;
  try {
    emailSent = await sendVerificationEmail(teacher, "teacher", verificationToken);
  } catch (error) {
    accessControl.teachers = accessControl.teachers.filter((item) => item.teacherId !== teacher.teacherId);
    await saveAccessControl(accessControl);
    console.error("Teacher verification email failed:", error.message);
    return res.status(502).json({ error: "Account could not be created because the verification email could not be sent." });
  }

  return res.status(201).json({
    ok: true,
    emailSent,
    emailVerificationRequired: REQUIRE_EMAIL_VERIFICATION,
    teacherApprovalRequired: true,
    teacher: { teacherId: teacher.teacherId, name: teacher.name, email: teacher.email, schoolId: teacher.schoolId, teachingLevel: teacher.teachingLevel }
  });
}));

app.post("/api/auth/teacher/login", (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: "email and password are required" });
  }
  const teacher = accessControl.teachers.find((item) => item.email.toLowerCase() === String(email).toLowerCase());
  if (!teacher) return res.status(404).json({ error: "Teacher account not found" });
  if (teacher.passwordHash !== hashSecret(password)) {
    return res.status(401).json({ error: "Invalid teacher credentials" });
  }
  if (emailVerificationRequired(teacher)) {
    return res.status(403).json({ error: "Please verify your email before signing in." });
  }
  if (teacher.approvalStatus === "pending") {
    return res.status(403).json({ error: "Your teacher account is waiting for Jam-Pak EDU owner approval. Please contact your school administrator if you need help." });
  }
  if (teacher.approvalStatus === "rejected") {
    return res.status(403).json({ error: "This teacher account was not approved. Please contact Jam-Pak EDU support." });
  }
  const accessToken = issueToken({ role: "teacher", teacherId: teacher.teacherId, teacherName: teacher.name });
  return res.json({
    ok: true,
    role: "teacher",
    accessToken,
    teacher: { teacherId: teacher.teacherId, name: teacher.name, email: teacher.email, schoolId: teacher.schoolId || null, teachingLevel: normalizeSchoolLevel(teacher.teachingLevel || "both") || "both" }
  });
});

app.post("/api/auth/student/register", asyncRoute(async (req, res) => {
  const { name, email, password, schoolId, teacherId, classId, gradeLevel } = req.body || {};
  if (!name || !email || !password || !schoolId || !teacherId) {
    return res.status(400).json({ error: "name, email, password, schoolId and teacherId are required" });
  }
  if (String(password).length < 8) {
    return res.status(400).json({ error: "Password must be at least 8 characters." });
  }
  if (REQUIRE_EMAIL_VERIFICATION && !RESEND_API_KEY) {
    return res.status(503).json({ error: "Email verification is enabled but the email service is not configured." });
  }

  const school = findSchoolById(String(schoolId).trim());
  if (!school) return res.status(404).json({ error: "Selected school was not found" });

  const teacher = accessControl.teachers.find((item) => item.teacherId === String(teacherId).trim());
  if (!teacher) return res.status(404).json({ error: "Teacher not found" });
  if (teacher.schoolId !== school.schoolId) {
    return res.status(400).json({ error: "Teacher does not belong to the selected school." });
  }

  const expectedLevel = learningLevelFromGrade(gradeLevel);
  if (expectedLevel && !schoolSupportsLevel(school, expectedLevel)) {
    return res.status(400).json({ error: `Please choose a ${expectedLevel} school for that grade level.` });
  }
  if (expectedLevel && !teacherSupportsLevel(teacher, expectedLevel)) {
    return res.status(400).json({ error: `Selected teacher is not set for ${expectedLevel} level.` });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  if (accessControl.students.some((item) => item.email.toLowerCase() === normalizedEmail)) {
    return res.status(409).json({ error: "Student email already exists" });
  }

  let linkedClass = null;
  if (classId) {
    linkedClass = accessControl.classes.find((cls) => cls.classId === String(classId).trim() && cls.teacherId === teacher.teacherId);
    if (!linkedClass) return res.status(404).json({ error: "Selected class not found for this teacher." });
  }

  const student = {
    studentId: `stu_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
    name: String(name).trim(),
    email: normalizedEmail,
    passwordHash: hashSecret(password),
    schoolId: school.schoolId,
    teacherId: teacher.teacherId,
    classId: linkedClass ? linkedClass.classId : null,
    gradeLevel: String(gradeLevel || "").trim() || null,
    memberships: linkedClass ? [{ teacherId: teacher.teacherId, classId: linkedClass.classId, joinedAt: Date.now() }] : [],
    createdAt: Date.now()
  };

  const verificationToken = createEmailVerification(student);

  accessControl.students.push(student);

  if (linkedClass) {
    linkedClass.students = Array.isArray(linkedClass.students) ? linkedClass.students : [];
    if (!linkedClass.students.some((item) => item.studentId === student.studentId)) {
      linkedClass.students.push({
        studentId: student.studentId,
        name: student.name,
        avatarId: "island-ace"
      });
    }
  }

  await saveAccessControl(accessControl);

  let emailSent = false;
  try {
    emailSent = await sendVerificationEmail(student, "student", verificationToken);
  } catch (error) {
    accessControl.students = accessControl.students.filter((item) => item.studentId !== student.studentId);
    if (linkedClass) {
      linkedClass.students = linkedClass.students.filter((item) => item.studentId !== student.studentId);
    }
    await saveAccessControl(accessControl);
    console.error("Student verification email failed:", error.message);
    return res.status(502).json({ error: "Account could not be created because the verification email could not be sent." });
  }

  return res.status(201).json({
    ok: true,
    emailSent,
    emailVerificationRequired: REQUIRE_EMAIL_VERIFICATION,
    student: publicStudent(student)
  });
}));

app.post("/api/auth/student/login", (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: "email and password are required" });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const student = accessControl.students.find((item) => item.email.toLowerCase() === normalizedEmail);
  if (!student) return res.status(404).json({ error: "Student account not found" });
  if (student.passwordHash !== hashSecret(password)) {
    return res.status(401).json({ error: "Invalid student credentials" });
  }
  if (emailVerificationRequired(student)) {
    return res.status(403).json({ error: "Please verify your email before signing in." });
  }

  const accessToken = issueToken({ role: "student", studentId: student.studentId, studentName: student.name });
  return res.json({
    ok: true,
    role: "student",
    accessToken,
    student: publicStudent(student)
  });
});

app.post("/api/auth/resend-verification", asyncRoute(async (req, res) => {
  const role = String(req.body?.role || "").trim();
  const email = String(req.body?.email || "").trim().toLowerCase();
  if (!["teacher", "student"].includes(role) || !email || email.length > 254) {
    return res.status(400).json({ error: "A valid account type and email are required." });
  }
  if (!RESEND_API_KEY) {
    return res.status(503).json({ error: "Email delivery is not configured. Please contact the JamPak EDU administrator." });
  }

  const throttleKey = `${role}:${email}`;
  const now = Date.now();
  for (const [key, expiresAt] of verificationResends) {
    if (expiresAt <= now) verificationResends.delete(key);
  }
  if ((verificationResends.get(throttleKey) || 0) > now) {
    return res.status(429).json({ error: "Please wait a minute before requesting another verification email." });
  }
  verificationResends.set(throttleKey, now + RESEND_COOLDOWN_MS);

  const accounts = role === "teacher" ? accessControl.teachers : accessControl.students;
  const account = accounts.find((item) => item.email.toLowerCase() === email);
  if (!account || !emailVerificationRequired(account)) {
    return res.status(202).json({ ok: true, message: "If the account needs verification, a new link will be sent." });
  }

  const previousTokenHash = account.emailVerificationTokenHash;
  const previousExpiry = account.emailVerificationExpiresAt;
  const verificationToken = createEmailVerification(account);
  try {
    await sendVerificationEmail(account, role, verificationToken);
    await saveAccessControl(accessControl);
  } catch (error) {
    if (previousTokenHash) account.emailVerificationTokenHash = previousTokenHash;
    else delete account.emailVerificationTokenHash;
    if (previousExpiry) account.emailVerificationExpiresAt = previousExpiry;
    else delete account.emailVerificationExpiresAt;
    console.error("Verification resend failed:", error.message);
    return res.status(502).json({ error: "Could not send the verification email. Please try again later." });
  }
  return res.status(202).json({ ok: true, message: "If the account needs verification, a new link will be sent." });
}));

app.post("/api/auth/password-reset/request", asyncRoute(async (req, res) => {
  const role = String(req.body?.role || "").trim();
  const email = String(req.body?.email || "").trim().toLowerCase();
  if (!["teacher", "student"].includes(role) || !email || email.length > 254) {
    return res.status(400).json({ error: "A valid account type and email are required." });
  }
  if (!RESEND_API_KEY) {
    return res.status(503).json({ error: "Password reset email is not configured. Please contact the JamPak EDU administrator." });
  }

  const throttleKey = `${role}:${email}`;
  const now = Date.now();
  for (const [key, expiresAt] of passwordResetRequests) {
    if (expiresAt <= now) passwordResetRequests.delete(key);
  }
  if ((passwordResetRequests.get(throttleKey) || 0) > now) {
    return res.status(429).json({ error: "Please wait a minute before requesting another password reset email." });
  }
  passwordResetRequests.set(throttleKey, now + RESEND_COOLDOWN_MS);

  const accounts = role === "teacher" ? accessControl.teachers : accessControl.students;
  const account = accounts.find((item) => item.email.toLowerCase() === email);
  if (!account || emailVerificationRequired(account)) {
    return res.status(202).json({ ok: true, message: "If an eligible account exists for that email, a password reset link will be sent." });
  }

  const previousTokenHash = account.passwordResetTokenHash;
  const previousExpiry = account.passwordResetExpiresAt;
  const rawToken = crypto.randomBytes(32).toString("hex");
  account.passwordResetTokenHash = hashSecret(rawToken);
  account.passwordResetExpiresAt = Date.now() + 60 * 60 * 1000;
  try {
    const sent = await sendPasswordResetEmail(account, role, rawToken);
    if (!sent) throw new Error("Email delivery is not configured.");
    await saveAccessControl(accessControl);
  } catch (error) {
    if (previousTokenHash) account.passwordResetTokenHash = previousTokenHash;
    else delete account.passwordResetTokenHash;
    if (previousExpiry) account.passwordResetExpiresAt = previousExpiry;
    else delete account.passwordResetExpiresAt;
    console.error("Password reset email failed:", error.message);
    return res.status(502).json({ error: "Could not send a password reset email. Please try again later." });
  }
  return res.status(202).json({ ok: true, message: "If an eligible account exists for that email, a password reset link will be sent." });
}));

app.get("/api/auth/reset-password", (req, res) => {
  const role = String(req.query.role || "").trim();
  const id = String(req.query.id || "").trim();
  const token = String(req.query.token || "").trim();
  if (!["teacher", "student"].includes(role) || !id || !/^[a-f0-9]{64}$/i.test(token)) {
    return res.status(400).send("This password reset link is invalid or has expired.");
  }
  const escapeAttribute = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  })[character]);
  res.type("html").send(`<!doctype html>
    <html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Reset Jam-Pak EDU password</title>
    <style>body{font:16px Arial,sans-serif;background:#101010;color:#fff;max-width:440px;margin:12vh auto;padding:24px}form{display:grid;gap:14px}input,button{font:inherit;padding:12px;border-radius:8px}button{background:#0a9a3c;color:#fff;border:0;cursor:pointer}p{line-height:1.5}</style>
    <h1>Choose a new password</h1><p>Use at least 8 characters. This reset link can only be used once.</p>
    <form method="post" action="/api/auth/password-reset">
      <input type="hidden" name="role" value="${escapeAttribute(role)}">
      <input type="hidden" name="id" value="${escapeAttribute(id)}">
      <input type="hidden" name="token" value="${escapeAttribute(token)}">
      <label>New password<input type="password" name="password" minlength="8" autocomplete="new-password" required></label>
      <button type="submit">Reset password</button>
    </form></html>`);
});

app.post("/api/auth/password-reset", asyncRoute(async (req, res) => {
  const role = String(req.body?.role || "").trim();
  const id = String(req.body?.id || "").trim();
  const token = String(req.body?.token || "").trim();
  const password = String(req.body?.password || "");
  const accounts = role === "teacher" ? accessControl.teachers : role === "student" ? accessControl.students : null;
  const idField = role === "teacher" ? "teacherId" : "studentId";
  const account = accounts?.find((item) => item[idField] === id);
  if (!account || !/^[a-f0-9]{64}$/i.test(token)
    || account.passwordResetTokenHash !== hashSecret(token)
    || Number(account.passwordResetExpiresAt) < Date.now()) {
    return res.status(400).send("This password reset link is invalid or has expired. Request a new one and try again.");
  }
  if (password.length < 8) {
    return res.status(400).send("Your password must be at least 8 characters. Go back and try again.");
  }

  const previousPasswordHash = account.passwordHash;
  const previousTokenHash = account.passwordResetTokenHash;
  const previousExpiry = account.passwordResetExpiresAt;
  account.passwordHash = hashSecret(password);
  delete account.passwordResetTokenHash;
  delete account.passwordResetExpiresAt;
  try {
    await saveAccessControl(accessControl);
  } catch (error) {
    account.passwordHash = previousPasswordHash;
    account.passwordResetTokenHash = previousTokenHash;
    account.passwordResetExpiresAt = previousExpiry;
    throw error;
  }
  return res.send("Your password has been reset. You can now return to Jam-Pak EDU and sign in.");
}));

app.get("/api/auth/verify-email", asyncRoute(async (req, res) => {
  const role = String(req.query.role || "").trim();
  const id = String(req.query.id || "").trim();
  const token = String(req.query.token || "").trim();
  const collection = role === "teacher" ? accessControl.teachers : role === "student" ? accessControl.students : null;
  const idField = role === "teacher" ? "teacherId" : "studentId";
  const account = collection?.find((item) => item[idField] === id);

  if (!account || !token || account.emailVerificationTokenHash !== hashSecret(token) || Number(account.emailVerificationExpiresAt) < Date.now()) {
    return res.status(400).send("This verification link is invalid or has expired.");
  }

  account.emailVerifiedAt = Date.now();
  delete account.emailVerificationTokenHash;
  delete account.emailVerificationExpiresAt;
  await saveAccessControl(accessControl);
  return res.send("Email verified successfully. You can now return to JamPak EDU and sign in.");
}));

app.post("/api/owner/teachers/create", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["owner"]);
  if (!auth) return;
  const { name, email, password, schoolId, teachingLevel } = req.body || {};
  if (!name || !email || !password) {
    return res.status(400).json({ error: "name, email and password are required" });
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  if (accessControl.teachers.some((item) => item.email.toLowerCase() === normalizedEmail)) {
    return res.status(409).json({ error: "Teacher email already exists" });
  }
  const teacher = {
    teacherId: `t_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
    name: String(name).trim(),
    email: normalizedEmail,
    schoolId: schoolId ? String(schoolId).trim() : null,
    teachingLevel: normalizeSchoolLevel(teachingLevel || "") || "both",
    passwordHash: hashSecret(password),
    createdAt: Date.now()
  };
  accessControl.teachers.push(teacher);
  await saveAccessControl(accessControl);
  return res.json({ ok: true, teacher: { teacherId: teacher.teacherId, name: teacher.name, email: teacher.email } });
}));

app.get("/api/owner/teachers", (req, res) => {
  const auth = requireRole(req, res, ["owner"]);
  if (!auth) return;
  const teachers = accessControl.teachers.map((teacher) => ({
    teacherId: teacher.teacherId,
    name: teacher.name,
    email: teacher.email,
    createdAt: teacher.createdAt
  }));
  return res.json({ teachers });
});

app.post("/api/teacher/classes/create", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["teacher"]);
  if (!auth) return;
  const { className, gradeBand, subject } = req.body || {};
  if (!className) return res.status(400).json({ error: "className is required" });
  const teacherClass = {
    classId: `c_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
    teacherId: auth.teacherId,
    className: String(className).trim(),
    gradeBand: String(gradeBand || "").trim() || null,
    subject: String(subject || "").trim() || null,
    classCode: createClassCode(gradeBand),
    students: [],
    createdAt: Date.now()
  };
  accessControl.classes.push(teacherClass);
  await saveAccessControl(accessControl);
  return res.json({ ok: true, class: teacherClass });
}));

app.get("/api/teacher/classes", (req, res) => {
  const auth = requireRole(req, res, ["teacher"]);
  if (!auth) return;
  return res.json({ classes: listTeacherClasses(auth.teacherId) });
});

app.post("/api/student/classes/join", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["student"]);
  if (!auth) return;
  const classCode = String(req.body?.classCode || "").trim().toUpperCase();
  const teacherClass = accessControl.classes.find((item) => item.classCode === classCode);
  if (!teacherClass) return res.status(404).json({ error: "Class code not found." });

  const student = accessControl.students.find((item) => item.studentId === auth.studentId);
  if (!student) return res.status(404).json({ error: "Student account not found." });
  student.memberships = normalizeStudentMemberships(student);
  if (!student.memberships.some((item) => item.classId === teacherClass.classId)) {
    student.memberships.push({ teacherId: teacherClass.teacherId, classId: teacherClass.classId, joinedAt: Date.now() });
  }
  teacherClass.students = Array.isArray(teacherClass.students) ? teacherClass.students : [];
  if (!teacherClass.students.some((item) => item.studentId === student.studentId)) {
    teacherClass.students.push({ studentId: student.studentId, name: student.name, avatarId: student.avatarId || "island-ace" });
  }
  await saveAccessControl(accessControl);
  return res.json({ ok: true, student: publicStudent(student), class: {
    classId: teacherClass.classId,
    className: teacherClass.className,
    classCode: teacherClass.classCode,
    teacherId: teacherClass.teacherId,
    gradeBand: teacherClass.gradeBand,
    subject: teacherClass.subject
  } });
}));

app.get("/api/student/classes", (req, res) => {
  const auth = requireRole(req, res, ["student"]);
  if (!auth) return;
  const student = accessControl.students.find((item) => item.studentId === auth.studentId);
  if (!student) return res.status(404).json({ error: "Student account not found." });
  const memberships = normalizeStudentMemberships(student);
  const classes = memberships.map((membership) => {
    const teacherClass = accessControl.classes.find((item) => item.classId === membership.classId);
    const teacher = accessControl.teachers.find((item) => item.teacherId === membership.teacherId);
    if (!teacherClass) return null;
    return { classId: teacherClass.classId, className: teacherClass.className, classCode: teacherClass.classCode, gradeBand: teacherClass.gradeBand, subject: teacherClass.subject, teacherId: teacherClass.teacherId, teacherName: teacher?.name || "Teacher" };
  }).filter(Boolean);
  return res.json({ classes });
});

app.post("/api/teacher/classes/:classId/students/add", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["teacher"]);
  if (!auth) return;
  const teacherClass = accessControl.classes.find((cls) => cls.classId === req.params.classId && cls.teacherId === auth.teacherId);
  if (!teacherClass) return res.status(404).json({ error: "Class not found" });

  const { students } = req.body || {};
  if (!Array.isArray(students) || !students.length) {
    return res.status(400).json({ error: "students array is required" });
  }

  students.forEach((item) => {
    const name = typeof item === "string" ? item.trim() : String(item?.name || "").trim();
    if (!name) return;
    const avatarId = typeof item === "string" ? "island-ace" : String(item.avatarId || "island-ace");
    teacherClass.students.push({
      studentId: `s_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
      name,
      avatarId
    });
  });

  await saveAccessControl(accessControl);
  return res.json({ ok: true, class: teacherClass });
}));

app.post("/api/teacher/quizzes/create", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["teacher"]);
  if (!auth) return;
  const {
    classId, title, gradeBand, subject,
    revealAnswersImmediately = true,
    requireManualReviewForShortAnswers = false,
    showLeaderboard = true,
    questionLimit,
    questionTimeSeconds,
    waitForAllPlayers = true
  } = req.body || {};
  if (!classId || !title || !gradeBand || !subject) {
    return res.status(400).json({ error: "classId, title, gradeBand, subject are required" });
  }
  const teacherClass = accessControl.classes.find((cls) => cls.classId === classId && cls.teacherId === auth.teacherId);
  if (!teacherClass) return res.status(404).json({ error: "Class not found" });

  const parsedLimit = Number(questionLimit);
  const finalQuestionLimit = Number.isFinite(parsedLimit)
    ? Math.max(5, Math.min(60, Math.floor(parsedLimit)))
    : QUESTION_LIMIT_DEFAULT;

  const parsedSeconds = Number(questionTimeSeconds);
  const finalQuestionTimeSeconds = Number.isFinite(parsedSeconds)
    ? Math.max(5, Math.min(180, Math.floor(parsedSeconds)))
    : Math.ceil(QUESTION_TIME_LIMIT_MS_DEFAULT / 1000);

  const quiz = {
    quizId: `qz_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
    teacherId: auth.teacherId,
    classId,
    title: String(title).trim(),
    gradeBand: String(gradeBand).trim(),
    subject: String(subject).trim(),
    settings: {
      revealAnswersImmediately: Boolean(revealAnswersImmediately),
      requireManualReviewForShortAnswers: Boolean(requireManualReviewForShortAnswers),
      showLeaderboard: Boolean(showLeaderboard),
      questionLimit: finalQuestionLimit,
      questionTimeLimitMs: finalQuestionTimeSeconds * 1000,
      waitForAllPlayers: Boolean(waitForAllPlayers)
    },
    createdAt: Date.now()
  };
  accessControl.quizzes.push(quiz);
  await saveAccessControl(accessControl);
  return res.json({ ok: true, quiz });
}));

app.get("/api/teacher/quizzes", (req, res) => {
  const auth = requireRole(req, res, ["teacher"]);
  if (!auth) return;
  return res.json({ quizzes: listTeacherQuizzes(auth.teacherId) });
});

app.post("/api/teacher/assignments/create", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["teacher"]);
  if (!auth) return;
  const { classId, title, instructions, activityType = "Quiz", dueDate = "", points = 100 } = req.body || {};
  if (!classId || !title) return res.status(400).json({ error: "classId and title are required" });
  const teacherClass = accessControl.classes.find((item) => item.classId === classId && item.teacherId === auth.teacherId);
  if (!teacherClass) return res.status(404).json({ error: "Class not found" });
  const assignment = {
    assignmentId: `as_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
    teacherId: auth.teacherId,
    classId,
    title: String(title).trim(),
    instructions: String(instructions || "").trim(),
    activityType: String(activityType).trim() || "Quiz",
    dueDate: String(dueDate || "").trim(),
    points: Math.max(1, Math.min(1000, Number(points) || 100)),
    submissions: [],
    createdAt: Date.now()
  };
  accessControl.assignments.push(assignment);
  await saveAccessControl(accessControl);
  return res.status(201).json({ ok: true, assignment });
}));

app.get("/api/teacher/assignments", (req, res) => {
  const auth = requireRole(req, res, ["teacher"]);
  if (!auth) return;
  return res.json({ assignments: listTeacherAssignments(auth.teacherId) });
});

app.get("/api/teacher/classes/:classId/progress", (req, res) => {
  const auth = requireRole(req, res, ["teacher"]);
  if (!auth) return;
  const teacherClass = accessControl.classes.find((item) => item.classId === req.params.classId && item.teacherId === auth.teacherId);
  if (!teacherClass) return res.status(404).json({ error: "Class not found" });
  const assignments = listTeacherAssignments(auth.teacherId).filter((item) => item.classId === teacherClass.classId);
  const students = (teacherClass.students || []).map((student) => {
    const scores = assignments.flatMap((assignment) => (assignment.submissions || [])
      .filter((submission) => submission.studentId === student.studentId && submission.grade !== null && submission.grade !== undefined)
      .map((submission) => submission.grade));
    return { ...student, assignmentAverage: scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : null, assignmentsCompleted: scores.length };
  });
  const allScores = students.filter((student) => student.assignmentAverage !== null).map((student) => student.assignmentAverage);
  return res.json({ class: teacherClass, assignments, students, classAverage: allScores.length ? Math.round(allScores.reduce((sum, score) => sum + score, 0) / allScores.length) : null });
});

app.get("/api/student/assignments", (req, res) => {
  const auth = requireRole(req, res, ["student"]);
  if (!auth) return;
  const student = accessControl.students.find((item) => item.studentId === auth.studentId);
  if (!student) return res.status(404).json({ error: "Student account not found." });
  const classIds = new Set(normalizeStudentMemberships(student).map((membership) => membership.classId));
  const assignments = accessControl.assignments.filter((assignment) => classIds.has(assignment.classId)).map((assignment) => {
    const submission = (assignment.submissions || []).find((item) => item.studentId === student.studentId) || null;
    const teacherClass = accessControl.classes.find((item) => item.classId === assignment.classId);
    const teacher = accessControl.teachers.find((item) => item.teacherId === assignment.teacherId);
    return { ...assignment, submissions: undefined, submission, className: teacherClass?.className || "Class", teacherName: teacher?.name || "Teacher" };
  });
  return res.json({ assignments });
});

app.post("/api/student/assignments/:assignmentId/submit", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["student"]);
  if (!auth) return;
  const student = accessControl.students.find((item) => item.studentId === auth.studentId);
  const assignment = accessControl.assignments.find((item) => item.assignmentId === req.params.assignmentId);
  if (!student || !assignment) return res.status(404).json({ error: "Assignment not found" });
  const member = normalizeStudentMemberships(student).some((membership) => membership.classId === assignment.classId);
  if (!member) return res.status(403).json({ error: "You are not enrolled in this class." });
  const existing = assignment.submissions.find((item) => item.studentId === student.studentId);
  const submission = { studentId: student.studentId, response: String(req.body?.response || "").trim(), submittedAt: Date.now(), grade: existing?.grade ?? null, feedback: existing?.feedback || "" };
  if (existing) Object.assign(existing, submission);
  else assignment.submissions.push(submission);
  await saveAccessControl(accessControl);
  return res.json({ ok: true, submission });
}));

app.post("/api/teacher/assignments/:assignmentId/grade", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["teacher"]);
  if (!auth) return;
  const assignment = accessControl.assignments.find((item) => item.assignmentId === req.params.assignmentId && item.teacherId === auth.teacherId);
  if (!assignment) return res.status(404).json({ error: "Assignment not found" });
  const studentId = String(req.body?.studentId || "").trim();
  const grade = Number(req.body?.grade);
  if (!studentId || !Number.isFinite(grade)) return res.status(400).json({ error: "studentId and numeric grade are required" });
  const submission = assignment.submissions.find((item) => item.studentId === studentId);
  if (!submission) return res.status(404).json({ error: "Submission not found" });
  submission.grade = Math.max(0, Math.min(100, Math.round(grade)));
  submission.feedback = String(req.body?.feedback || "").trim();
  submission.gradedAt = Date.now();
  await saveAccessControl(accessControl);
  return res.json({ ok: true, submission });
}));

app.post("/api/teacher/quizzes/:quizId/start", (req, res) => {
  const auth = requireRole(req, res, ["teacher"]);
  if (!auth) return;
  const quiz = accessControl.quizzes.find((item) => item.quizId === req.params.quizId && item.teacherId === auth.teacherId);
  if (!quiz) return res.status(404).json({ error: "Quiz not found" });

  const teacher = accessControl.teachers.find((item) => item.teacherId === auth.teacherId);
  const teacherName = teacher ? teacher.name : "Teacher";
  const session = createSession({ mode: "host", gradeBand: quiz.gradeBand, subject: quiz.subject });
  const hostPlayer = createPlayer({ name: teacherName, avatarId: "island-ace" });
  session.players = [hostPlayer];
  session.roomCode = createUniqueRoomCode();
  session.playerCount = 1;
  session.started = true;
  session.hostPlayerId = hostPlayer.playerId;
  session.revealAnswersImmediately = quiz.settings.revealAnswersImmediately;
  session.requireManualReviewForShortAnswers = quiz.settings.requireManualReviewForShortAnswers;
  session.showLeaderboard = quiz.settings.showLeaderboard !== false;
  session.questionLimit = Number(quiz.settings.questionLimit || QUESTION_LIMIT_DEFAULT);
  session.questionTimeLimitMs = Number(quiz.settings.questionTimeLimitMs || QUESTION_TIME_LIMIT_MS_DEFAULT);
  session.waitForAllPlayers = quiz.settings.waitForAllPlayers !== false;
  session.currentRound = null;
  session.quizId = quiz.quizId;
  session.classId = quiz.classId;
  session.mode = "teacher_host";

  sessions.set(session.sessionId, session);
  roomToSession.set(session.roomCode, session.sessionId);
  return res.json({
    ok: true,
    quizId: quiz.quizId,
    sessionId: session.sessionId,
    roomCode: session.roomCode,
    playerId: hostPlayer.playerId
  });
});

app.get("/api/teacher/reviews/pending", (req, res) => {
  const auth = requireRole(req, res, ["teacher"]);
  if (!auth) return;
  const teacherQuizIds = new Set(listTeacherQuizzes(auth.teacherId).map((quiz) => quiz.quizId));
  const pending = accessControl.manualReviews.filter((item) => teacherQuizIds.has(item.quizId) && item.status === "pending");
  return res.json({ pending });
});

app.post("/api/teacher/reviews/:reviewId/grade", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["teacher"]);
  if (!auth) return;
  const review = accessControl.manualReviews.find((item) => item.reviewId === req.params.reviewId);
  if (!review) return res.status(404).json({ error: "Review item not found" });
  const teacherQuizIds = new Set(listTeacherQuizzes(auth.teacherId).map((quiz) => quiz.quizId));
  if (!teacherQuizIds.has(review.quizId)) return res.status(403).json({ error: "Forbidden" });

  const { points } = req.body || {};
  if (typeof points !== "number") return res.status(400).json({ error: "points number is required" });
  review.status = "graded";
  review.pointsAwarded = points;
  review.gradedAt = Date.now();

  const session = sessions.get(review.sessionId);
  if (session) {
    const player = (session.players || []).find((item) => item.playerId === review.playerId);
    if (player) player.score += points;
  }

  await saveAccessControl(accessControl);
  return res.json({ ok: true, review });
}));

// -- Browse approved question prompts (never expose answer keys publicly) -
app.get("/api/questions", (req, res) => {
  const { gradeBand, subject } = req.query;
  let list = questionBank.filter((question) => question.reviewStatus === "approved");
  if (gradeBand) list = list.filter(q => q.gradeBand === gradeBand);
  if (subject)   list = list.filter(q =>
    q.subject.toLowerCase()  === subject.toLowerCase() ||
    q.category.toLowerCase() === subject.toLowerCase()
  );
  const questions = list.map((question) => ({
    id: question.id,
    gradeBand: question.gradeBand,
    subject: question.subject,
    category: question.category,
    difficulty: question.difficulty,
    type: question.type,
    prompt: question.prompt,
    options: question.options,
    explanation: question.explanation
  }));
  res.json({ total: questions.length, questions });
});

app.get("/api/questions/topics", (req, res) => {
  const gradeBand = String(req.query.gradeBand || "").trim();
  const subject = String(req.query.subject || "").trim();
  if (!/^(?:[1-9]|1[01])$/.test(gradeBand) || !subject || subject.length > 60) {
    return res.status(400).json({ error: "A grade from 1 to 11 and a valid subject are required." });
  }
  const counts = new Map();
  questionBank
    .filter((question) => question.reviewStatus === "approved"
      && String(question.gradeBand) === gradeBand
      && String(question.subject).toLowerCase() === subject.toLowerCase())
    .forEach((question) => {
      const topic = String(question.category || subject).trim();
      counts.set(topic, (counts.get(topic) || 0) + 1);
    });
  return res.json({
    topics: [...counts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }))
  });
});

app.get("/api/questions/review", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["owner", "teacher"]);
  if (!auth) return;
  const limit = Number(req.query.limit || 30);
  const offset = Number(req.query.offset || 0);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0) {
    return res.status(400).json({ error: "Review pagination must use a limit from 1 to 50 and a non-negative offset." });
  }
  const pending = database.isConfigured()
    ? await database.listQuestionsByStatus("pending", { limit, offset })
    : (() => {
        const all = questionBank.filter((question) => question.reviewStatus === "pending");
        return { questions: all.slice(offset, offset + limit), total: all.length };
      })();
  return res.json({
    questions: pending.questions,
    total: pending.total,
    nextOffset: offset + pending.questions.length
  });
}));

app.patch("/api/questions/:questionId/review", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["owner", "teacher"]);
  if (!auth) return;
  const reviewStatus = String(req.body?.reviewStatus || "");
  if (!["approved", "rejected"].includes(reviewStatus)) {
    return res.status(400).json({ error: "reviewStatus must be approved or rejected." });
  }
  const question = questionBank.find((item) => item.id === req.params.questionId);
  if (!question) return res.status(404).json({ error: "Question not found." });

  const gradeBand = String(req.body?.gradeBand || question.gradeBand).trim();
  const subject = String(req.body?.subject || question.subject).trim();
  const category = String(req.body?.category || question.category || subject).trim();
  const explanation = typeof req.body?.explanation === "string"
    ? req.body.explanation.trim()
    : String(question.explanation || "").trim();
  if (!/^(?:[1-9]|1[01])$/.test(gradeBand) || !subject || !category) {
    return res.status(400).json({ error: "Choose an individual grade, subject, and topic before reviewing." });
  }
  if (reviewStatus === "approved" && question.type === "mcq"
    && (!Array.isArray(question.options) || question.options.length < 2
      || !question.options.some((option) => option.id === question.correctOptionId))) {
    return res.status(400).json({ error: "Add at least two answer choices and a valid correct choice before approving." });
  }
  if (reviewStatus === "approved" && question.type === "true_false"
    && typeof question.correctBoolean !== "boolean") {
    return res.status(400).json({ error: "Set the correct true/false answer before approving." });
  }
  if (reviewStatus === "approved" && question.type === "short_answer"
    && (!Array.isArray(question.acceptableAnswers) || !question.acceptableAnswers.some((answer) => String(answer).trim()))) {
    return res.status(400).json({ error: "Add at least one accepted answer before approving." });
  }
  if (database.isConfigured()) {
    const updated = await database.updateQuestionReview(question.id, {
      reviewStatus,
      explanation,
      gradeBand,
      subject,
      category
    });
    if (!updated) return res.status(404).json({ error: "Question not found in the database." });
  }
  question.gradeBand = gradeBand;
  question.subject = subject;
  question.category = category;
  question.explanation = explanation;
  question.reviewStatus = reviewStatus;
  question.reviewNote = "";
  saveBank(questionBank);
  return res.json({ ok: true, questionId: question.id, reviewStatus });
}));

// -- Import questions (saves to database and local backup) ----
app.post("/api/questions/import", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["owner", "teacher"]);
  if (!auth) return;
  const incoming = req.body?.questions;
  if (!Array.isArray(incoming) || !incoming.length) {
    return res.status(400).json({ error: "Body must include questions: []" });
  }

  const normalized = incoming.map((q, i) => normalizeQuestion(q, i));
  const crossGradeDuplicateIds = findCrossGradeDuplicateIds(questionBank.concat(normalized));
  normalized.forEach((q) => {
    q.authorRole = auth.role;
    const crossGradeDuplicate = crossGradeDuplicateIds.has(q.id);
    const reviewNotes = [];
    if (auth.role === "teacher") reviewNotes.push("Submitted by a teacher; approval is required.");
    if (crossGradeDuplicate) reviewNotes.push(CROSS_GRADE_REVIEW_NOTE);
    q.reviewNote = reviewNotes.join(" ");
    q.reviewStatus = auth.role === "owner" && !crossGradeDuplicate ? "approved" : "pending";
    if (auth.role === "teacher") q.authorTeacherId = auth.teacherId;
  });

  // Deduplicate by id
  const existingIds = new Set(questionBank.map(q => q.id));
  const fresh = normalized.filter(q => !existingIds.has(q.id));

  if (database.isConfigured()) await database.insertQuestions(fresh);
  questionBank = questionBank.concat(fresh);
  saveBank(questionBank);

  return res.json({
    ok: true,
    imported: fresh.length,
    pendingReview: fresh.filter((question) => question.reviewStatus === "pending").length,
    duplicatesSkipped: normalized.length - fresh.length,
    total: questionBank.filter((question) => question.reviewStatus === "approved").length
  });
}));

// -- Delete all imported questions (reset to seed) ------------
app.delete("/api/questions/reset", asyncRoute(async (req, res) => {
  const auth = requireRole(req, res, ["owner"]);
  if (!auth) return;
  questionBank = applyLegacyQuestionReview(seedQuestions);
  if (database.isConfigured()) {
    await database.resetQuestions(questionBank);
  }
  if (fs.existsSync(bankFile)) fs.unlinkSync(bankFile);
  res.json({ ok: true, total: questionBank.length });
}));

// -- Sessions -------------------------------------------------
app.post("/api/session/create", (req, res) => {
  const { mode, gradeBand, subject, category, hostName, avatarId } = req.body || {};
  if (!mode || !gradeBand || !subject) {
    return res.status(400).json({ error: "mode, gradeBand, subject are required" });
  }

  const session = createSession({ mode, gradeBand, subject: category || subject });
  session.filters.subject = subject;
  session.filters.category = category || subject;
  session.players     = [];
  let hostPlayer = null;
  if (hostName) {
    hostPlayer = createPlayer({ name: hostName, avatarId });
    session.players.push(hostPlayer);
  }
  session.roomCode    = mode === "host" ? createUniqueRoomCode() : null;
  session.playerCount = session.players.length;
  session.started = false;
  session.hostPlayerId = hostPlayer ? hostPlayer.playerId : null;
  session.revealAnswersImmediately = true;
  session.showLeaderboard = true;
  session.requireManualReviewForShortAnswers = false;
  session.questionLimit = QUESTION_LIMIT_DEFAULT;
  session.questionTimeLimitMs = QUESTION_TIME_LIMIT_MS_DEFAULT;
  session.waitForAllPlayers = isMultiplayerSession(session);
  session.currentRound = null;

  sessions.set(session.sessionId, session);
  if (session.roomCode) roomToSession.set(session.roomCode, session.sessionId);

  return res.json({
    sessionId: session.sessionId,
    roomCode: session.roomCode,
    playerCount: session.playerCount,
    playerId: hostPlayer ? hostPlayer.playerId : null,
    started: Boolean(session.started),
    waitingForHost: false,
    leaderboard: leaderboardFor(session)
  });
});

app.post("/api/session/join", (req, res) => {
  const { roomCode, playerName, avatarId } = req.body || {};
  if (!roomCode) return res.status(400).json({ error: "roomCode is required" });
  const normalizedRoomCode = String(roomCode).toUpperCase();
  if (!ROOM_CODE_PATTERN.test(normalizedRoomCode)) {
    return res.status(400).json({ error: "Room code must match JAM + 5 digits (example: JAM01234)." });
  }

  const sessionId = roomToSession.get(normalizedRoomCode);
  if (!sessionId) return res.status(404).json({ error: "Room not found" });

  const session = sessions.get(sessionId);
  if (!session)  return res.status(404).json({ error: "Session not found" });

  let joinedPlayer = null;
  if (playerName) {
    joinedPlayer = createPlayer({ name: playerName, avatarId });
    session.players.push(joinedPlayer);
  }
  session.playerCount = session.players.length;

  return res.json({
    sessionId: session.sessionId,
    roomCode: session.roomCode,
    playerCount: session.playerCount,
    filters: session.filters,
    playerId: joinedPlayer ? joinedPlayer.playerId : null,
    started: Boolean(session.started),
    waitingForHost: !session.started,
    leaderboard: leaderboardFor(session)
  });
});

app.post("/api/session/:sessionId/start", (req, res) => {
  const session = sessions.get(req.params.sessionId);
  if (!session) return res.status(404).json({ error: "Session not found" });
  const playerId = String(req.body?.playerId || "").trim();
  if (!playerId || playerId !== session.hostPlayerId) {
    return res.status(403).json({ error: "Only the host can start this game." });
  }
  session.started = true;
  return res.json({ ok: true, started: true });
});

app.get("/api/session/:sessionId", (req, res) => {
  const session = sessions.get(req.params.sessionId);
  if (!session) return res.status(404).json({ error: "Session not found" });
  return res.json({
    sessionId: session.sessionId,
    roomCode: session.roomCode,
    playerCount: session.playerCount,
    mode: session.mode,
    filters: session.filters,
    started: Boolean(session.started),
    leaderboard: leaderboardFor(session)
  });
});

app.get("/api/session/:sessionId/leaderboard", (req, res) => {
  const session = sessions.get(req.params.sessionId);
  if (!session) return res.status(404).json({ error: "Session not found" });
  return res.json({ leaderboard: leaderboardFor(session) });
});

app.get("/api/leaderboard", asyncRoute(async (req, res) => {
  const gradeBand = String(req.query.gradeBand || "").trim();
  const subject = String(req.query.subject || "").trim();
  if (gradeBand && !/^(?:[1-9]|1[01])$/.test(gradeBand)) {
    return res.status(400).json({ error: "gradeBand must be between 1 and 11." });
  }
  if (subject.length > 60) return res.status(400).json({ error: "subject is too long." });

  const results = database.isConfigured()
    ? await database.getLeaderboard({ gradeBand, subject })
    : localQuizResults
      .filter((result) => (!gradeBand || result.gradeBand === gradeBand) && (!subject || result.subject.toLowerCase() === subject.toLowerCase()))
      .sort((a, b) => b.score - a.score || b.correctAnswers - a.correctAnswers || new Date(a.completedAt) - new Date(b.completedAt))
      .reduce((best, result) => {
        const previous = best.find((entry) => entry.nickname.toLowerCase() === result.nickname.toLowerCase());
        if (!previous) best.push(result);
        else if (result.score > previous.score || (result.score === previous.score && result.correctAnswers > previous.correctAnswers)) {
          best[best.indexOf(previous)] = result;
        }
        return best;
      }, [])
      .slice(0, 50);
  return res.json({ leaderboard: publicLeaderboard(results), persistent: database.isConfigured() });
}));

app.get("/api/session/:sessionId/next-question", asyncRoute(async (req, res) => {
  const session = sessions.get(req.params.sessionId);
  if (!session) return res.status(404).json({ error: "Session not found" });
  const completedSession = () => ({
    done: true,
    message: "No more questions for this session.",
    showLeaderboard: shouldShowLeaderboard(session),
    showGlobalLeaderboard: session.mode !== "teacher_host",
    leaderboard: shouldShowLeaderboard(session) ? leaderboardFor(session) : []
  });

  const playerId = String(req.query.playerId || "").trim() || null;
  const multiplayer = isMultiplayerSession(session);

  if (multiplayer) {
    if (!session.started) {
      return res.json({ done: false, waiting: true, waitingForHost: true, waitReason: "host" });
    }
    if (!session.currentRound) {
      const round = createRoundForSession(session, questionBank);
      if (!round) {
        await persistSessionResults(session);
        return res.json(completedSession());
      }
    }

    const progress = roundProgress(session);
    const hasAnswered = playerId ? session.currentRound.answeredPlayerIds.includes(playerId) : false;
    const shouldAdvance = shouldAdvanceRound(session, progress, hasAnswered);

    if (shouldAdvance) {
      session.currentRound = null;
      const nextRound = createRoundForSession(session, questionBank);
      if (!nextRound) {
        await persistSessionResults(session);
        return res.json(completedSession());
      }
      const nextProgress = roundProgress(session);
      return res.json({
        done: false,
        waiting: false,
        question: nextRound.question,
        questionNumber: nextRound.questionNumber,
        questionLimit: Number(session.questionLimit || QUESTION_LIMIT_DEFAULT),
        secondsLeft: nextProgress ? nextProgress.secondsLeft : 0,
        totalPlayers: nextProgress ? nextProgress.totalPlayers : Math.max(1, (session.players || []).length),
        answeredCount: nextProgress ? nextProgress.answeredCount : 0
      });
    }

    if (hasAnswered) {
      return res.json({
        done: false,
        waiting: true,
        waitReason: "players",
        secondsLeft: progress.secondsLeft,
        answeredCount: progress.answeredCount,
        totalPlayers: progress.totalPlayers,
        questionNumber: session.currentRound.questionNumber,
        questionLimit: Number(session.questionLimit || QUESTION_LIMIT_DEFAULT)
      });
    }

    return res.json({
      done: false,
      waiting: false,
      question: session.currentRound.question,
      questionNumber: session.currentRound.questionNumber,
      questionLimit: Number(session.questionLimit || QUESTION_LIMIT_DEFAULT),
      secondsLeft: progress.secondsLeft,
      totalPlayers: progress.totalPlayers,
      answeredCount: progress.answeredCount
    });
  }

  const limit = Number(session.questionLimit || QUESTION_LIMIT_DEFAULT);
  if ((session.askedQuestionIds || []).length >= limit) {
    session.currentRound = null;
    await persistSessionResults(session);
    return res.json(completedSession());
  }

  const q = getNextQuestion(session, questionBank.filter((question) => question.reviewStatus === "approved"));
  if (!q) {
    await persistSessionResults(session);
    return res.json(completedSession());
  }

  const roundQuestion = buildRoundQuestion(q);
  session.currentRound = {
    questionId: q.id,
    correctOptionId: roundQuestion.correctOptionId,
    question: roundQuestion.question,
    answeredPlayerIds: []
  };
  return res.json({
    done: false,
    waiting: false,
    question: roundQuestion.question,
    questionNumber: (session.askedQuestionIds || []).length,
    questionLimit: limit,
    secondsLeft: Math.ceil(Number(session.questionTimeLimitMs || QUESTION_TIME_LIMIT_MS_DEFAULT) / 1000)
  });
}));

app.post("/api/session/:sessionId/answer", asyncRoute(async (req, res) => {
  const session = sessions.get(req.params.sessionId);
  if (!session) return res.status(404).json({ error: "Session not found" });

  const { questionId, selectedOptionId, answerText, answerBoolean, playerId, timedOut } = req.body || {};
  const q = questionBank.find((x) => x.id === questionId);
  if (!q) return res.status(404).json({ error: "Question not found" });

  const multiplayer = isMultiplayerSession(session);
  if (multiplayer) {
    if (!playerId) return res.status(400).json({ error: "playerId is required for multiplayer answers" });
    if (!(session.players || []).some((player) => player.playerId === playerId)) {
      return res.status(403).json({ error: "Player is not part of this game." });
    }
    if (!session.currentRound || session.currentRound.questionId !== questionId) {
      return res.status(409).json({ error: "This question is no longer active." });
    }
    if (session.currentRound.answeredPlayerIds.includes(playerId)) {
      return res.status(409).json({ error: "You already answered this question." });
    }
  }

  const type = q.type || "mcq";
  let isCorrect = false;
  let pendingManualReview = false;
  let pointsDelta = 0;

  if (timedOut === true) {
    isCorrect = false;
  } else if (type === "mcq") {
    const hasServedRound = session.currentRound && session.currentRound.questionId === questionId;
    const correctOptionId = hasServedRound
      ? session.currentRound.correctOptionId
      : q.correctOptionId;
    isCorrect = correctOptionId === selectedOptionId;
  } else if (type === "true_false") {
    isCorrect = q.correctBoolean === Boolean(answerBoolean);
  } else if (type === "short_answer") {
    if (session.requireManualReviewForShortAnswers && session.quizId) {
      pendingManualReview = true;
      const player = (session.players || []).find((item) => item.playerId === playerId);
      accessControl.manualReviews.push({
        reviewId: `rv_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
        quizId: session.quizId,
        classId: session.classId || null,
        sessionId: session.sessionId,
        playerId: playerId || null,
        playerName: player ? player.name : "Unknown",
        questionId: q.id,
        prompt: q.prompt,
        answerText: String(answerText || ""),
        status: "pending",
        createdAt: Date.now()
      });
      await saveAccessControl(accessControl);
    } else {
      const submitted = normalizeFreeText(answerText);
      const acceptable = (q.acceptableAnswers || []).map((a) => normalizeFreeText(a)).filter(Boolean);
      isCorrect = acceptable.includes(submitted);
    }
  } else if (type === "learning") {
    isCorrect = true;
  }

  if (multiplayer && session.currentRound && playerId) {
    session.currentRound.answeredPlayerIds.push(playerId);
  }

  if (!pendingManualReview) pointsDelta = isCorrect ? SCORE_CORRECT : SCORE_INCORRECT;
  let playerScore = null;
  if (playerId) {
    const player = (session.players || []).find((item) => item.playerId === playerId);
    if (player) {
      player.score += pointsDelta;
      player.questionsAnswered += 1;
      if (isCorrect) player.correctAnswers += 1;
      playerScore = player.score;
    }
  }

  const revealAnswer = session.revealAnswersImmediately !== false && !pendingManualReview;
  const progress = multiplayer ? roundProgress(session) : null;

  return res.json({
    isCorrect: pendingManualReview ? null : isCorrect,
    type,
    pointsDelta,
    playerScore,
    pendingManualReview,
    revealAnswer,
    explanation: revealAnswer ? (q.explanation || "") : "",
    correctOptionId: revealAnswer
      ? (session.currentRound && session.currentRound.questionId === questionId ? session.currentRound.correctOptionId : (q.correctOptionId || null))
      : null,
    acceptableAnswers: revealAnswer ? (q.acceptableAnswers || []) : [],
    correctBoolean: revealAnswer ? q.correctBoolean : null,
    waitingForOthers: multiplayer ? Boolean(progress && !progress.timedOut && session.waitForAllPlayers && !progress.everyoneAnswered) : false,
    secondsLeft: progress ? progress.secondsLeft : null,
    answeredCount: progress ? progress.answeredCount : null,
    totalPlayers: progress ? progress.totalPlayers : null,
    leaderboard: leaderboardFor(session)
  });
}));

app.use((error, _req, res, next) => {
  console.error("Request failed:", error);
  if (res.headersSent) return next(error);
  return res.status(500).json({ error: "The server could not complete this request. Please try again." });
});

function normalizeAccessControlState(state) {
  const normalized = loadAccessControl(state);
  normalized.schools = normalizeSchoolCatalog(normalized.schools);
  normalized.teachers = normalizeTeacherProfiles(normalized.teachers, normalized.schools);
  normalized.students.forEach((student) => {
    if (!Array.isArray(student.memberships)) student.memberships = normalizeStudentMemberships(student);
  });
  normalized.classes.forEach((teacherClass) => {
    if (!teacherClass.classCode) teacherClass.classCode = createClassCode(teacherClass.gradeBand);
  });
  return normalized;
}

async function startServer() {
  if (database.isConfigured()) {
    questionBank = await database.initialize(questionBank);
    const storedState = await database.loadApplicationState();
    Object.assign(accessControl, normalizeAccessControlState(storedState || accessControl));
    await saveAccessControl(accessControl);
    console.log(`Connected to PostgreSQL. Loaded ${questionBank.length} questions.`);
    const pendingCount = questionBank.filter((question) => question.reviewStatus === "pending").length;
    if (pendingCount) console.log(`${pendingCount} questions need teacher review before public play.`);
  } else {
    if (process.env.NODE_ENV === "production") {
      throw new Error("DATABASE_URL is required in production so account, classroom, question, and leaderboard data survive restarts.");
    }
    await saveAccessControl(accessControl);
    console.warn("DATABASE_URL is not set; quiz results and question changes are not durable across restarts.");
  }
  app.listen(PORT, () => console.log(`Jam-Pak EDU running: http://localhost:${PORT}`));
}

startServer().catch(async (error) => {
  console.error("Could not start Jam-Pak EDU:", error);
  await database.close();
  process.exitCode = 1;
});
