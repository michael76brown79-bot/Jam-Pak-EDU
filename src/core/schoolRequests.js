function normalizeSchoolName(name) {
  return String(name || "").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function findMatchingSchool(schools, name) {
  const key = normalizeSchoolName(name);
  return (Array.isArray(schools) ? schools : []).find((school) => normalizeSchoolName(school.name) === key) || null;
}

function normalizeSchoolRequest(input, { schools, requests }, now = Date.now()) {
  const schoolName = String(input?.schoolName || "").trim();
  const parish = String(input?.parish || "").trim();
  const level = String(input?.level || "").trim().toLowerCase();
  const requesterName = String(input?.requesterName || "").trim();
  const requesterEmail = String(input?.requesterEmail || "").trim().toLowerCase();
  const officialContact = String(input?.officialContact || "").trim();

  if (schoolName.length < 3 || schoolName.length > 120 || parish.length < 2 || parish.length > 80
    || !["primary", "high", "both"].includes(level)
    || requesterName.length < 2 || requesterName.length > 100
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requesterEmail)
    || officialContact.length < 5 || officialContact.length > 300) {
    return { error: "Enter the school name, parish, level, your name and email, and an official school website, phone, or email." };
  }

  if (findMatchingSchool(schools, schoolName)) {
    return { error: "That school is already listed. Try searching for it by name." };
  }
  const normalizedName = normalizeSchoolName(schoolName);
  const duplicateRequest = (Array.isArray(requests) ? requests : []).some((request) =>
    request.status === "pending" && normalizeSchoolName(request.schoolName) === normalizedName
  );
  if (duplicateRequest) {
    return { error: "A request for that school is already waiting for review." };
  }
  if ((Array.isArray(requests) ? requests : []).filter((request) => request.status === "pending").length >= 250) {
    return { error: "School requests are temporarily full. Please try again later." };
  }

  return {
    request: {
      requestId: `sr_${now}_${Math.random().toString(36).slice(2, 8)}`,
      schoolName,
      parish,
      level,
      requesterName,
      requesterEmail,
      officialContact,
      status: "pending",
      createdAt: now
    }
  };
}

function createApprovedSchool(request, schools) {
  if (findMatchingSchool(schools, request.schoolName)) {
    return { error: "That school is already listed." };
  }
  const slug = normalizeSchoolName(`${request.schoolName} ${request.parish}`).replace(/\s+/g, "_");
  return {
    school: {
      schoolId: `sch_${slug}`,
      name: request.schoolName,
      parish: request.parish,
      level: request.level
    }
  };
}

module.exports = { createApprovedSchool, findMatchingSchool, normalizeSchoolName, normalizeSchoolRequest };
