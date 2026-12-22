import {
  AlertSeverity,
  AlertType,
  LeaveStatus,
  LeaveType,
  Prisma,
  PrismaClient,
  SystemRole,
  TaskApprovalStatus,
  TaskPriority,
  TaskStatus,
  TaskType,
  TimesheetStatus,
} from "@prisma/client";
import {
  addUtcDays,
  formatIsoDate,
  getDefaultWeekRange,
} from "../src/lib/capacity";

const prisma = new PrismaClient();
const DEMO_PREFIX = "demo-";

interface CentreContext {
  code: string;
  name: string;
  centreUnitId: string;
  btechUnitId: string;
  coordUnitId: string;
  facilityUnitId: string;
  pwSkillsUnitId: string;
  sstUnitId: string;
  director: UserLite;
  hod: UserLite;
  coordinator: UserLite;
  facilityMgr: UserLite;
  pwFsd: UserLite;
  pwDa: UserLite;
  sst1: UserLite;
  sst2: UserLite;
  pythonFac: UserLite;
  javaFac: UserLite;
  dsaFac: UserLite;
  cfFac: UserLite;
  fsdFac: UserLite;
  extraBtechFacs: UserLite[];
}

interface UserLite {
  id: string;
  employeeCode: string;
  name: string;
  systemRole: SystemRole;
  specialization: string | null;
  primaryCentreId: string | null;
  managerId: string | null;
  dailyCapacityHours: number;
}

const DEMO_SKILLS: Array<[string, string]> = [
  ["DSA", "B.Tech Core"],
  ["Python", "B.Tech Core"],
  ["Java", "B.Tech Core"],
  ["Computer Fundamentals", "B.Tech Core"],
  ["Full Stack Development", "PW Skills"],
  ["Data Analytics", "PW Skills"],
  ["Teaching & Pedagogy", "Academics"],
  ["Facilities & Operations", "Operations"],
  ["Student Success & SST", "SST"],
  ["SQL", "Data & Backend"],
  ["React/Node", "Full Stack"],
  ["Exam Moderation", "Assessments"],
  ["Classroom Management", "Academics"],
  ["Facility Ops", "Operations"],
  ["Student Mentoring", "SST"],
];

async function clearPreviousDemoData() {
  // Delete only tagged demo rows ("demo-*"), preserving all Users, Roles, OrgUnits,
  // TeamMemberships, and any user-created non-demo tasks/leaves/timesheets/alerts.
  await prisma.alert.deleteMany({
    where: {
      OR: [
        { id: { startsWith: DEMO_PREFIX } },
        { taskId: { startsWith: DEMO_PREFIX } },
      ],
    },
  });
  await prisma.timesheet.deleteMany({
    where: {
      OR: [
        { id: { startsWith: DEMO_PREFIX } },
        { taskId: { startsWith: DEMO_PREFIX } },
      ],
    },
  });
  await prisma.taskAuditLog.deleteMany({
    where: {
      OR: [
        { id: { startsWith: DEMO_PREFIX } },
        { taskId: { startsWith: DEMO_PREFIX } },
      ],
    },
  });
  await prisma.taskAssignee.deleteMany({
    where: { taskId: { startsWith: DEMO_PREFIX } },
  });
  await prisma.taskSkill.deleteMany({
    where: { taskId: { startsWith: DEMO_PREFIX } },
  });
  await prisma.task.deleteMany({
    where: { id: { startsWith: DEMO_PREFIX } },
  });
  await prisma.leave.deleteMany({
    where: { id: { startsWith: DEMO_PREFIX } },
  });
  await prisma.holiday.deleteMany({
    where: { id: { startsWith: DEMO_PREFIX } },
  });
}

async function main() {
  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  );
  const { startDate: thisMon, endDate: thisFri } = getDefaultWeekRange(now);
  const thisTue = addUtcDays(thisMon, 1);
  const thisWed = addUtcDays(thisMon, 2);
  const thisThu = addUtcDays(thisMon, 3);

  const nextMon = addUtcDays(thisMon, 7);
  const nextTue = addUtcDays(nextMon, 1);
  const nextWed = addUtcDays(nextMon, 2);
  const nextThu = addUtcDays(nextMon, 3);
  const nextFri = addUtcDays(nextMon, 4);

  const twoDaysAgo = addUtcDays(todayUtc, -2);
  const fourDaysAgo = addUtcDays(todayUtc, -4);
  const lkoHolidayDate =
    formatIsoDate(todayUtc) === formatIsoDate(thisFri) ? thisThu : thisFri;

  const isOnBuild = process.argv.includes("--on-build");
  if (isOnBuild) {
    if (process.env.VERCEL_SEED_DEMO === "false") {
      console.log("Skipping seed:demo --on-build (VERCEL_SEED_DEMO=false).");
      return;
    }
    const existingDemoCount = await prisma.task.count({
      where: { id: { startsWith: DEMO_PREFIX } },
    });
    if (existingDemoCount > 0 && process.env.VERCEL_SEED_DEMO !== "true") {
      console.log(
        `Skipping seed:demo --on-build (${existingDemoCount} demo tasks already exist).`
      );
      return;
    }
  }

  console.log(
    `Seeding KamKaz demo operations dataset (${formatIsoDate(thisMon)}..${formatIsoDate(nextFri)}) without touching Users/Roles/OrgUnits...`
  );

  await clearPreviousDemoData();

  // 1. Load existing Users, OrgUnits, and non-demo Task codes
  const [allUsers, allOrgUnits, nonDemoTasks] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        employeeCode: true,
        name: true,
        systemRole: true,
        specialization: true,
        primaryCentreId: true,
        managerId: true,
        dailyCapacityHours: true,
        memberships: { select: { orgUnitId: true } },
      },
      orderBy: { employeeCode: "asc" },
    }),
    prisma.orgUnit.findMany({
      select: { id: true, code: true, name: true, type: true, parentId: true },
    }),
    prisma.task.findMany({
      where: { id: { not: { startsWith: DEMO_PREFIX } } },
      select: { code: true },
    }),
  ]);

  const orgByCode = new Map(allOrgUnits.map((o) => [o.code, o]));
  const academicHead = allUsers.find(
    (u) => u.systemRole === SystemRole.ACADEMIC_HEAD
  );
  if (!academicHead) {
    throw new Error(
      "Cannot run seed:demo: no active ACADEMIC_HEAD user found. Run `npm run db:seed` first."
    );
  }

  const usedCodes = new Set(nonDemoTasks.map((t) => t.code));
  let codeCounter = 3001;
  function nextTaskCode(): string {
    while (usedCodes.has(`IOI-${codeCounter}`)) {
      codeCounter++;
    }
    const code = `IOI-${codeCounter++}`;
    usedCodes.add(code);
    return code;
  }

  // 2. Upsert Skill catalog cleanly
  const skillIdByName = new Map<string, string>();
  for (const [name, category] of DEMO_SKILLS) {
    const skill = await prisma.skill.upsert({
      where: { name },
      create: { name, category },
      update: { category },
    });
    skillIdByName.set(name, skill.id);
  }

  async function upsertUserSkills(
    userId: string,
    entries: Array<[string, number]>
  ) {
    for (const [skillName, proficiency] of entries) {
      const skillId = skillIdByName.get(skillName);
      if (!skillId) continue;
      await prisma.userSkill.upsert({
        where: { userId_skillId: { userId, skillId } },
        create: { userId, skillId, proficiency },
        update: { proficiency },
      });
    }
  }

  // 3. Resolve all 4 Centres dynamically from existing OrgUnits & Users
  const centreCodes = ["LKO", "BLR", "PNE", "NOI"] as const;
  const centres: CentreContext[] = [];

  for (const code of centreCodes) {
    const centreUnit = orgByCode.get(`CTR-${code}`);
    const btechUnit = orgByCode.get(`UNIT-${code}-BTECH`);
    const coordUnit = orgByCode.get(`UNIT-${code}-COORD`);
    const facilityUnit = orgByCode.get(`UNIT-${code}-FAC`);
    const pwSkillsUnit = orgByCode.get(`UNIT-${code}-PWSKILLS`);
    const sstUnit = orgByCode.get(`UNIT-${code}-SST`);

    if (
      !centreUnit ||
      !btechUnit ||
      !coordUnit ||
      !facilityUnit ||
      !pwSkillsUnit ||
      !sstUnit
    ) {
      throw new Error(
        `Missing expected OrgUnit hierarchy for centre ${code}. Run base seed first.`
      );
    }

    const centreUsers = allUsers.filter((u) => u.primaryCentreId === centreUnit.id);
    const byUnit = (unitId: string) =>
      centreUsers.filter((u) => u.memberships.some((m) => m.orgUnitId === unitId));

    const director = centreUsers.find((u) => u.systemRole === SystemRole.DIRECTOR);
    const hod = centreUsers.find((u) => u.systemRole === SystemRole.HOD);
    const coordinator = centreUsers.find(
      (u) => u.systemRole === SystemRole.ACADEMIC_COORDINATOR
    );
    const facilityMgr = centreUsers.find(
      (u) => u.systemRole === SystemRole.FACILITY_MANAGER
    );
    const pwMembers = byUnit(pwSkillsUnit.id);
    const sstMembers = byUnit(sstUnit.id);
    const btechFacs = byUnit(btechUnit.id).filter(
      (u) => u.systemRole === SystemRole.FACULTY
    );

    const findFac = (specMatch: string) =>
      btechFacs.find((u) =>
        (u.specialization ?? "").toLowerCase().includes(specMatch.toLowerCase())
      );

    const pythonFac = findFac("python");
    const javaFac = findFac("java");
    const dsaFac = findFac("dsa");
    const cfFac = findFac("computer fundamentals");
    const fsdFac = findFac("full stack");

    const pwFsd =
      pwMembers.find((u) =>
        (u.specialization ?? "").toLowerCase().includes("full stack")
      ) ?? pwMembers[0];
    const pwDa =
      pwMembers.find((u) =>
        (u.specialization ?? "").toLowerCase().includes("analytics")
      ) ?? pwMembers[1] ?? pwMembers[0];
    const sst1 = sstMembers[0];
    const sst2 = sstMembers[1] ?? sstMembers[0];

    if (
      !director ||
      !hod ||
      !coordinator ||
      !facilityMgr ||
      !pwFsd ||
      !pwDa ||
      !sst1 ||
      !sst2 ||
      !pythonFac ||
      !javaFac ||
      !dsaFac ||
      !cfFac ||
      !fsdFac
    ) {
      throw new Error(
        `Incomplete user roster in centre CTR-${code}. Ensure base users exist.`
      );
    }

    const coreIds = new Set([
      pythonFac.id,
      javaFac.id,
      dsaFac.id,
      cfFac.id,
      fsdFac.id,
    ]);
    const extraBtechFacs = btechFacs.filter((f) => !coreIds.has(f.id));

    centres.push({
      code,
      name: centreUnit.name,
      centreUnitId: centreUnit.id,
      btechUnitId: btechUnit.id,
      coordUnitId: coordUnit.id,
      facilityUnitId: facilityUnit.id,
      pwSkillsUnitId: pwSkillsUnit.id,
      sstUnitId: sstUnit.id,
      director,
      hod,
      coordinator,
      facilityMgr,
      pwFsd,
      pwDa,
      sst1,
      sst2,
      pythonFac,
      javaFac,
      dsaFac,
      cfFac,
      fsdFac,
      extraBtechFacs,
    });
  }

  // 4. Populate comprehensive skill proficiencies across all centres
  await upsertUserSkills(academicHead.id, [
    ["Exam Moderation", 5],
    ["Classroom Management", 5],
    ["Teaching & Pedagogy", 5],
  ]);

  for (const c of centres) {
    await upsertUserSkills(c.director.id, [
      ["Exam Moderation", 5],
      ["Classroom Management", 4],
      ["Teaching & Pedagogy", 5],
    ]);
    await upsertUserSkills(c.hod.id, [
      ["DSA", 5],
      ["Exam Moderation", 5],
      ["Classroom Management", 5],
      ["Teaching & Pedagogy", 5],
    ]);
    await upsertUserSkills(c.coordinator.id, [
      ["Classroom Management", 5],
      ["Teaching & Pedagogy", 4],
      ["Exam Moderation", 4],
    ]);
    await upsertUserSkills(c.facilityMgr.id, [
      ["Facilities & Operations", 5],
      ["Facility Ops", 5],
    ]);
    await upsertUserSkills(c.pwFsd.id, [
      ["Full Stack Development", 5],
      ["React/Node", 5],
      ["SQL", 4],
      ["Student Mentoring", 4],
    ]);
    await upsertUserSkills(c.pwDa.id, [
      ["Data Analytics", 5],
      ["SQL", 5],
      ["Python", 4],
      ["Student Mentoring", 4],
    ]);
    await upsertUserSkills(c.sst1.id, [
      ["Student Success & SST", 5],
      ["Student Mentoring", 5],
    ]);
    await upsertUserSkills(c.sst2.id, [
      ["Student Success & SST", 5],
      ["Student Mentoring", 4],
    ]);
    await upsertUserSkills(c.dsaFac.id, [
      ["DSA", 5],
      ["Python", 4],
      ["Classroom Management", 4],
      ["Exam Moderation", 4],
      ["Teaching & Pedagogy", 5],
    ]);
    await upsertUserSkills(c.pythonFac.id, [
      ["Python", 5],
      ["SQL", 4],
      ["Data Analytics", 4],
      ["Classroom Management", 5],
      ["Exam Moderation", 4],
      ["Teaching & Pedagogy", 5],
    ]);
    await upsertUserSkills(c.javaFac.id, [
      ["Java", 5],
      ["SQL", 4],
      ["Classroom Management", 5],
      ["Exam Moderation", 5],
      ["Teaching & Pedagogy", 5],
    ]);
    await upsertUserSkills(c.cfFac.id, [
      ["Computer Fundamentals", 5],
      ["SQL", 3],
      ["Classroom Management", 4],
      ["Teaching & Pedagogy", 4],
    ]);
    await upsertUserSkills(c.fsdFac.id, [
      ["Full Stack Development", 5],
      ["React/Node", 5],
      ["SQL", 4],
      ["Classroom Management", 4],
      ["Teaching & Pedagogy", 5],
    ]);
    for (const extra of c.extraBtechFacs) {
      await upsertUserSkills(extra.id, [
        ["Computer Fundamentals", 4],
        ["Classroom Management", 4],
        ["Teaching & Pedagogy", 4],
      ]);
    }

    // Pre-configure HOD AutoApprovalRules (STUDENT_QUERY auto-approved, others reviewed)
    await prisma.autoApprovalRule.upsert({
      where: {
        managerId_taskType: {
          managerId: c.hod.id,
          taskType: TaskType.STUDENT_QUERY,
        },
      },
      create: {
        managerId: c.hod.id,
        taskType: TaskType.STUDENT_QUERY,
        autoApprove: true,
      },
      update: { autoApprove: true },
    });
    await prisma.autoApprovalRule.upsert({
      where: {
        managerId_taskType: {
          managerId: c.hod.id,
          taskType: TaskType.TEACHING,
        },
      },
      create: {
        managerId: c.hod.id,
        taskType: TaskType.TEACHING,
        autoApprove: false,
      },
      update: { autoApprove: false },
    });
  }

  // Helper creators for clean audit trails, skills, and assignments
  let taskSeq = 1;
  async function createDemoTask(input: {
    idSuffix: string;
    title: string;
    description: string;
    orgUnitId: string;
    creator: UserLite;
    assignee: UserLite;
    taskType: TaskType;
    priority: TaskPriority;
    status?: TaskStatus;
    estimatedHours: number;
    startDate: Date;
    dueDate: Date;
    approvalStatus?: TaskApprovalStatus;
    pendingApproverId?: string | null;
    requiresManagerApproval?: boolean;
    approvedById?: string | null;
    criticalJustification?: string | null;
    skillNames?: string[];
    wasRecommended?: boolean;
    auditLogs?: Array<{
      actorId: string;
      action: string;
      note: string;
      toValue?: Prisma.InputJsonValue;
    }>;
  }) {
    const id = `${DEMO_PREFIX}task-${input.idSuffix}-${taskSeq++}`;
    const code = nextTaskCode();
    const approvalStatus = input.approvalStatus ?? TaskApprovalStatus.APPROVED;
    const status = input.status ?? TaskStatus.IN_PROGRESS;
    const approvedById =
      approvalStatus === TaskApprovalStatus.APPROVED
        ? (input.approvedById ?? input.creator.id)
        : null;
    const approvedAt =
      approvalStatus === TaskApprovalStatus.APPROVED ? new Date() : null;

    const task = await prisma.task.create({
      data: {
        id,
        code,
        title: input.title,
        description: input.description,
        status,
        priority: input.priority,
        taskType: input.taskType,
        approvalStatus,
        requiresManagerApproval: Boolean(input.requiresManagerApproval),
        pendingApproverId: input.pendingApproverId ?? null,
        approvedById,
        approvedAt,
        criticalJustification: input.criticalJustification ?? null,
        estimatedHours: input.estimatedHours,
        startDate: input.startDate,
        dueDate: input.dueDate,
        orgUnitId: input.orgUnitId,
        assigneeId: input.assignee.id,
        creatorId: input.creator.id,
        wasRecommended: Boolean(input.wasRecommended),
        recommendedUserId: input.wasRecommended ? input.assignee.id : null,
      },
    });

    await prisma.taskAssignee.create({
      data: {
        taskId: task.id,
        userId: input.assignee.id,
        allocatedHours: input.estimatedHours,
      },
    });

    for (const skillName of input.skillNames ?? []) {
      const skillId = skillIdByName.get(skillName);
      if (!skillId) continue;
      await prisma.taskSkill.create({
        data: { taskId: task.id, skillId, minProficiency: 3 },
      });
    }

    const logs = input.auditLogs ?? [
      {
        actorId: input.creator.id,
        action: "CREATED",
        note: `Scheduled ${code}: ${input.title}`,
        toValue: {
          code,
          priority: input.priority,
          taskType: input.taskType,
          approvalStatus,
          estimatedHours: input.estimatedHours,
        },
      },
      ...(input.assignee.id !== input.creator.id
        ? [
            {
              actorId: input.creator.id,
              action: "ASSIGNED",
              note: `Assigned to ${input.assignee.name} (${input.estimatedHours}h)`,
              toValue: {
                assigneeId: input.assignee.id,
                assigneeName: input.assignee.name,
              },
            },
          ]
        : []),
    ];

    for (let i = 0; i < logs.length; i++) {
      await prisma.taskAuditLog.create({
        data: {
          id: `${id}-audit-${i + 1}`,
          taskId: task.id,
          actorId: logs[i].actorId,
          action: logs[i].action,
          note: logs[i].note,
          toValue: logs[i].toValue ?? Prisma.JsonNull,
        },
      });
    }

    return task;
  }

  let tsSeq = 1;
  async function createDemoTimesheet(input: {
    userId: string;
    taskId: string;
    workDate: Date;
    hoursLogged: number;
    notes: string;
    status: TimesheetStatus;
    reviewedById?: string;
  }) {
    await prisma.timesheet.create({
      data: {
        id: `${DEMO_PREFIX}ts-${tsSeq++}`,
        userId: input.userId,
        taskId: input.taskId,
        workDate: input.workDate,
        hoursLogged: input.hoursLogged,
        notes: input.notes,
        status: input.status,
        submittedAt:
          input.status !== TimesheetStatus.DRAFT ? new Date() : null,
        reviewedById:
          input.status === TimesheetStatus.APPROVED
            ? (input.reviewedById ?? null)
            : null,
        reviewedAt:
          input.status === TimesheetStatus.APPROVED ? new Date() : null,
      },
    });
  }

  // 5. Seed Holidays & Leaves BEFORE weekly tasks so utilization bands stay exact
  const lko = centres[0];
  const blr = centres[1];
  const pne = centres[2];
  const noi = centres[3];

  await prisma.holiday.create({
    data: {
      id: `${DEMO_PREFIX}holiday-lko-1`,
      name: "Regional Festival Holiday — IOI Lucknow",
      date: lkoHolidayDate,
      isOptional: false,
      orgUnitId: lko.centreUnitId,
    },
  });

  await prisma.leave.createMany({
    data: [
      {
        id: `${DEMO_PREFIX}leave-blr-half`,
        userId: blr.javaFac.id,
        type: LeaveType.CASUAL,
        startDate: thisWed,
        endDate: thisWed,
        hoursPerDay: 4.0,
        reason: "Half-day personal medical appointment",
        status: LeaveStatus.APPROVED,
        approvedById: blr.director.id,
        approvedAt: new Date(),
      },
      {
        id: `${DEMO_PREFIX}leave-pne-full`,
        userId: pne.fsdFac.id,
        type: LeaveType.ANNUAL,
        startDate: thisThu,
        endDate: thisThu,
        hoursPerDay: 8.0,
        reason: "Family travel leave (full day)",
        status: LeaveStatus.APPROVED,
        approvedById: pne.hod.id,
        approvedAt: new Date(),
      },
      {
        id: `${DEMO_PREFIX}leave-noi-half`,
        userId: noi.pythonFac.id,
        type: LeaveType.SICK,
        startDate: nextTue,
        endDate: nextTue,
        hoursPerDay: 4.0,
        reason: "Dental follow-up (half day next week)",
        status: LeaveStatus.APPROVED,
        approvedById: noi.hod.id,
        approvedAt: new Date(),
      },
      {
        id: `${DEMO_PREFIX}leave-lko-pending`,
        userId: lko.sst2.id,
        type: LeaveType.CASUAL,
        startDate: nextWed,
        endDate: nextWed,
        hoursPerDay: 8.0,
        reason: "Attending university convocation",
        status: LeaveStatus.PENDING,
      },
    ],
  });

  // Track same-day escalation tasks & sample tasks for timesheets
  const alertPayloads: Prisma.AlertCreateManyInput[] = [];
  let alertSeq = 1;

  // 6. Seed Weekly Academic Baseline & Deliberate Utilization Spread for ALL 4 Centres (This Week & Next Week)
  for (const c of centres) {
    const isLko = c.code === "LKO";
    const isBlr = c.code === "BLR";
    const isPne = c.code === "PNE";
    const isNoi = c.code === "NOI";
    const tag = c.code.toLowerCase();

    const weeks: Array<{
      key: "w1" | "w2";
      label: string;
      mon: Date;
      tue: Date;
      wed: Date;
      thu: Date;
      fri: Date;
    }> = [
      {
        key: "w1",
        label: "This Week",
        mon: thisMon,
        tue: thisTue,
        wed: thisWed,
        thu: thisThu,
        fri: thisFri,
      },
      {
        key: "w2",
        label: "Next Week",
        mon: nextMon,
        tue: nextTue,
        wed: nextWed,
        thu: nextThu,
        fri: nextFri,
      },
    ];

    for (const w of weeks) {
      // Scale hours cleanly when IOI Lucknow has the 1-day holiday in Week 1 (32h available)
      const isLkoHolidayWeek = isLko && w.key === "w1";
      const overdueInThisWeek =
        w.key === "w1" && twoDaysAgo.getTime() >= thisMon.getTime();
      const dsaOverdueOffset =
        overdueInThisWeek && (isLko || isBlr) ? 3 : 0;
      const pyOverdueOffset = overdueInThisWeek && isNoi ? 3 : 0;

      // -----------------------------------------------------------------------
      // A. HOD (3 TEACHING classes/wk + moderation + review -> Optimal 80%-88%)
      // -----------------------------------------------------------------------
      const hodClass1 = await createDemoTask({
        idSuffix: `${tag}-${w.key}-hod-c1`,
        title: `B.Tech Core Seminar — System Architecture (${w.label})`,
        description: `HOD weekly technical seminar on scalable architectures for ${c.name}.`,
        orgUnitId: c.btechUnitId,
        creator: c.director,
        assignee: c.hod,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: w.key === "w1" ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.mon,
        dueDate: w.mon,
        skillNames: ["Teaching & Pedagogy", "DSA"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-hod-c2`,
        title: `Competitive Coding & Complexity Clinic (${w.label})`,
        description: `Department-wide problem solving session led by HOD — ${c.name}.`,
        orgUnitId: c.btechUnitId,
        creator: c.director,
        assignee: c.hod,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: 2,
        startDate: w.wed,
        dueDate: w.wed,
        skillNames: ["DSA", "Classroom Management"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-hod-c3`,
        title: `Mid-Sem Syllabus & CO-PO Alignment Session (${w.label})`,
        description: `Curriculum alignment class & faculty workshop at ${c.name}.`,
        orgUnitId: c.btechUnitId,
        creator: c.director,
        assignee: c.hod,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: 2,
        startDate: w.thu,
        dueDate: w.thu,
        skillNames: ["Teaching & Pedagogy"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-hod-mod`,
        title: `CT-2 Paper Moderation & Rubric Audit — ${c.name}`,
        description: `Moderate B.Tech CT-2 question papers across Python, Java, and DSA.`,
        orgUnitId: c.btechUnitId,
        creator: c.director,
        assignee: c.hod,
        taskType: TaskType.QUESTION_PAPER,
        priority: TaskPriority.HIGH,
        status: w.key === "w1" ? TaskStatus.IN_REVIEW : TaskStatus.TODO,
        estimatedHours: isLkoHolidayWeek ? 10 : 12,
        startDate: w.mon,
        dueDate: w.thu,
        skillNames: ["Exam Moderation"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-hod-ops`,
        title: `Academic Governance & Accreditation Dossier — ${c.name}`,
        description: `Weekly faculty observation reports and semester exam compliance review.`,
        orgUnitId: c.btechUnitId,
        creator: c.director,
        assignee: c.hod,
        taskType: TaskType.OTHERS,
        priority: TaskPriority.MEDIUM,
        status: w.key === "w1" ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        estimatedHours: isLkoHolidayWeek ? 10 : isPne && w.key === "w1" ? 11 : 15,
        startDate: w.tue,
        dueDate: w.fri,
        skillNames: ["Exam Moderation", "Classroom Management"],
      });

      if (w.key === "w1") {
        await createDemoTimesheet({
          userId: c.hod.id,
          taskId: hodClass1.id,
          workDate: w.mon,
          hoursLogged: 3,
          notes: `Completed System Architecture seminar for ${c.name}`,
          status: TimesheetStatus.APPROVED,
          reviewedById: c.director.id,
        });
      }

      // -----------------------------------------------------------------------
      // B. DSA Faculty (4 TEACHING classes/wk + Paper Setting + Invigilation -> OVERLOADED 120%–130%)
      // -----------------------------------------------------------------------
      const dsaClass1 = await createDemoTask({
        idSuffix: `${tag}-${w.key}-dsa-1`,
        title: `DSA Lecture — Trees & Recursion (Sem 3)`,
        description: `Binary trees, traversals, and recursion tree complexity analysis.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.dsaFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.HIGH,
        status: w.key === "w1" ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.mon,
        dueDate: w.mon,
        skillNames: ["DSA", "Classroom Management"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-dsa-2`,
        title: `DSA Lab — Graphs & Shortest Paths (Sem 3)`,
        description: `Hands-on BFS, DFS, and Dijkstra lab evaluation.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.dsaFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.HIGH,
        status: TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.tue,
        dueDate: w.tue,
        skillNames: ["DSA"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-dsa-3`,
        title: `DSA Problem Solving — Dynamic Programming (Sem 5)`,
        description: `Memoization & tabulation workshop for Sem 5 cohort.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.dsaFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.thu,
        dueDate: w.thu,
        skillNames: ["DSA", "Teaching & Pedagogy"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-dsa-4`,
        title: `DSA Mock Coding & Complexity Review (Sem 3)`,
        description: `Weekly timed coding practice and time-complexity walkthrough.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.dsaFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.wed,
        dueDate: w.wed,
        skillNames: ["DSA"],
      });
      const dsaPaper = await createDemoTask({
        idSuffix: `${tag}-${w.key}-dsa-paper`,
        title: `Create CT-2 Question Paper — DSA`,
        description: `Draft Set A & Set B DSA Class Test-2 papers covering Trees & DP.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.dsaFac,
        taskType: TaskType.QUESTION_PAPER,
        priority: TaskPriority.HIGH,
        status: w.key === "w1" ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        estimatedHours: isLkoHolidayWeek ? 12 - dsaOverdueOffset : 14 - dsaOverdueOffset,
        startDate: w.mon,
        dueDate: w.thu,
        skillNames: ["DSA", "Exam Moderation"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-dsa-rubric`,
        title: `Draft CT-2 Answer Key & Rubric — DSA`,
        description: `Prepare edge-case test suite and step-marking rubric for DSA paper.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.dsaFac,
        taskType: TaskType.QUESTION_PAPER,
        priority: TaskPriority.HIGH,
        status: TaskStatus.TODO,
        estimatedHours: isLkoHolidayWeek ? 10 : 14,
        startDate: w.tue,
        dueDate: w.fri,
        skillNames: ["DSA", "Exam Moderation"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-dsa-invig`,
        title: `Mid-Sem Exam Invigilation — Hall A`,
        description: `Morning and afternoon exam hall invigilation roster duty.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.dsaFac,
        taskType: TaskType.INVIGILATION,
        priority: TaskPriority.HIGH,
        status: TaskStatus.TODO,
        estimatedHours: isLkoHolidayWeek ? 6 : 9,
        startDate: w.wed,
        dueDate: w.fri,
        skillNames: ["Classroom Management"],
      });

      if (w.key === "w1") {
        await createDemoTimesheet({
          userId: c.dsaFac.id,
          taskId: dsaClass1.id,
          workDate: w.mon,
          hoursLogged: 3,
          notes: "Delivered Trees & Recursion lecture and live whiteboard trace",
          status: TimesheetStatus.APPROVED,
          reviewedById: c.hod.id,
        });
        await createDemoTimesheet({
          userId: c.dsaFac.id,
          taskId: dsaPaper.id,
          workDate: w.tue,
          hoursLogged: 4,
          notes: "Drafted 6 Set-A DSA CT-2 questions; awaiting HOD review",
          status: TimesheetStatus.SUBMITTED,
        });
      }

      // -----------------------------------------------------------------------
      // C. Python Faculty (4 classes/wk; Overloaded in LKO & BLR W1 ~118%, Optimal in PNE & NOI ~85%)
      // -----------------------------------------------------------------------
      const pyOverloaded = (isLko || isBlr) && w.key === "w1";
      const pyAvail =
        isLkoHolidayWeek ? 32 : isNoi && w.key === "w2" ? 36 : 40;
      const pyTargetHours = pyOverloaded
        ? Math.round(pyAvail * 1.2) // ~38h (LKO) / 48h (BLR) -> 119%-120%
        : Math.round(pyAvail * 0.85) - pyOverdueOffset; // ~31h-34h -> ~85%

      const pyClass1 = await createDemoTask({
        idSuffix: `${tag}-${w.key}-py-1`,
        title: `Python Lab — NumPy & Pandas Practice (Sem 1)`,
        description: `Vectorized array indexing and DataFrame cleaning lab.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.pythonFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.HIGH,
        status: w.key === "w1" ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.mon,
        dueDate: w.mon,
        skillNames: ["Python", "Data Analytics"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-py-2`,
        title: `Python Lecture — OOP & Exception Handling (Sem 1)`,
        description: `Classes, inheritance, and custom exception workflows.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.pythonFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.tue,
        dueDate: w.tue,
        skillNames: ["Python", "Classroom Management"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-py-3`,
        title: `Python Workshop — Data Visualization & CSV Pipelines`,
        description: `Interactive Matplotlib and exploratory dataset lab.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.pythonFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.wed,
        dueDate: w.wed,
        skillNames: ["Python"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-py-4`,
        title: `Python Doubt Clinic & Project Code Review (Sem 1)`,
        description: `One-on-one debugging and mini-project checkpoint.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.pythonFac,
        taskType: TaskType.STUDENT_QUERY,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: 2,
        startDate: w.thu,
        dueDate: w.thu,
        skillNames: ["Python", "Teaching & Pedagogy"],
      });
      // Remaining hours split across CT-2 paper & invigilation (+ same-day urgent replacement for LKO W1 = 8h!)
      const lkoUrgentOffset = isLko && w.key === "w1" ? 8 : 0;
      const pyRemainder = Math.max(8, pyTargetHours - 11 - lkoUrgentOffset);
      const pyPaperHours = Math.round(pyRemainder * 0.6);
      const pyInvigHours = Math.max(4, pyRemainder - pyPaperHours);

      await createDemoTask({
        idSuffix: `${tag}-${w.key}-py-paper`,
        title: `Create CT-2 Question Paper — Python`,
        description: `Design Python CT-2 coding and output-tracing questions.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.pythonFac,
        taskType: TaskType.QUESTION_PAPER,
        priority: TaskPriority.HIGH,
        status: w.key === "w1" ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        estimatedHours: pyPaperHours,
        startDate: w.mon,
        dueDate: w.thu,
        skillNames: ["Python", "Exam Moderation"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-py-invig`,
        title: `Mid-Sem Exam Invigilation — Hall B`,
        description: `Invigilation duty and attendance sheet verification for Hall B.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.pythonFac,
        taskType: TaskType.INVIGILATION,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: pyInvigHours,
        startDate: w.wed,
        dueDate: w.fri,
        skillNames: ["Classroom Management"],
      });

      if (w.key === "w1") {
        await createDemoTimesheet({
          userId: c.pythonFac.id,
          taskId: pyClass1.id,
          workDate: w.mon,
          hoursLogged: 3,
          notes: "Completed NumPy & Pandas Lab Batch 1-A",
          status: isLko ? TimesheetStatus.DRAFT : TimesheetStatus.APPROVED,
          reviewedById: isLko ? undefined : c.hod.id,
        });
      }

      // -----------------------------------------------------------------------
      // D. Java Faculty (4 classes/wk + Mid-Sem Paper + Invigilation -> Optimal 82%–88%)
      //    (Accounts for BLR 4h leave in W1 & LKO same-day 3h Coordinator class in W1)
      // -----------------------------------------------------------------------
      const javaAvail = isLkoHolidayWeek ? 32 : isBlr && w.key === "w1" ? 36 : 40;
      const javaTarget = Math.round(javaAvail * 0.85);
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-java-1`,
        title: `Java OOPs & Collections Session (Sem 2)`,
        description: `ArrayList, HashMap internals, and Comparator design patterns.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.javaFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.HIGH,
        status: w.key === "w1" ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.mon,
        dueDate: w.mon,
        skillNames: ["Java", "Classroom Management"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-java-2`,
        title: `Java Lab — Multithreading & Streams API (Sem 2)`,
        description: `ExecutorService concurrency exercises and Stream pipelines.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.javaFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.tue,
        dueDate: w.tue,
        skillNames: ["Java"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-java-3`,
        title: `Java Spring Boot Micro-Service Demo (Sem 4)`,
        description: `REST controllers, validation, and JPA repositories walkthrough.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.javaFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.thu,
        dueDate: w.thu,
        skillNames: ["Java", "SQL"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-java-4`,
        title: `Java Coding Assessment Practice (Sem 2)`,
        description: `Hands-on debugging & exception handling test practice.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.javaFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: 2,
        startDate: w.fri,
        dueDate: w.fri,
        skillNames: ["Java"],
      });
      const javaPaperHours = Math.max(8, Math.round((javaTarget - 11) * 0.65));
      const javaInvigHours = Math.max(4, javaTarget - 11 - javaPaperHours);
      const javaPaper = await createDemoTask({
        idSuffix: `${tag}-${w.key}-java-paper`,
        title: `Prepare Mid-Sem Exam Paper — Java`,
        description: `Prepare Java OOPs & Collections Mid-Sem question paper and key.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.javaFac,
        taskType: TaskType.QUESTION_PAPER,
        priority: TaskPriority.HIGH,
        status: w.key === "w1" ? TaskStatus.IN_REVIEW : TaskStatus.TODO,
        estimatedHours: javaPaperHours,
        startDate: w.mon,
        dueDate: w.thu,
        skillNames: ["Java", "Exam Moderation"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-java-invig`,
        title: `Mid-Sem Exam Invigilation — Hall B`,
        description: `Afternoon Mid-Sem exam invigilation and script bundling.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.javaFac,
        taskType: TaskType.INVIGILATION,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: javaInvigHours,
        startDate: w.wed,
        dueDate: w.fri,
        skillNames: ["Classroom Management"],
      });

      if (w.key === "w1") {
        await createDemoTimesheet({
          userId: c.javaFac.id,
          taskId: javaPaper.id,
          workDate: w.mon,
          hoursLogged: 4,
          notes: "Completed 75% of Mid-Sem Java paper draft",
          status: TimesheetStatus.SUBMITTED,
        });
      }

      // -----------------------------------------------------------------------
      // E. Computer Fundamentals Faculty (3 classes/wk + light manual -> UNDER-UTILIZED ~48%-54%)
      // -----------------------------------------------------------------------
      const cfAvail = isLkoHolidayWeek ? 32 : 40;
      const cfExtraHours = Math.max(5, Math.round(cfAvail * 0.5) - 9);
      const cfClass1 = await createDemoTask({
        idSuffix: `${tag}-${w.key}-cf-1`,
        title: `Computer Fundamentals — Digital Logic Lecture`,
        description: `Number systems, Karnaugh maps, and combinational circuits.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.cfFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: w.key === "w1" ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.mon,
        dueDate: w.mon,
        skillNames: ["Computer Fundamentals", "Teaching & Pedagogy"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-cf-2`,
        title: `Computer Fundamentals — OS Process Scheduling Lab`,
        description: `Round-robin, SJF, and deadlock simulation exercises.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.cfFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.wed,
        dueDate: w.wed,
        skillNames: ["Computer Fundamentals"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-cf-3`,
        title: `Computer Fundamentals — DBMS Normalization Session`,
        description: `ER diagrams and BCNF normalization walkthrough.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.cfFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.LOW,
        status: TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.fri,
        dueDate: w.fri,
        skillNames: ["Computer Fundamentals", "SQL"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-cf-manual`,
        title: `Update Operating Systems Lab Workbook — ${c.name}`,
        description: `Refresh Linux shell scripting lab exercises for Sem 1.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.cfFac,
        taskType: TaskType.OTHERS,
        priority: TaskPriority.LOW,
        status: TaskStatus.TODO,
        estimatedHours: cfExtraHours,
        startDate: w.tue,
        dueDate: w.thu,
        skillNames: ["Computer Fundamentals"],
      });

      if (w.key === "w1") {
        await createDemoTimesheet({
          userId: c.cfFac.id,
          taskId: cfClass1.id,
          workDate: w.mon,
          hoursLogged: 3,
          notes: "Conducted Digital Logic lecture for Sem 1",
          status: TimesheetStatus.APPROVED,
          reviewedById: c.hod.id,
        });
      }

      // Any extra B.Tech faculty (such as PW-054 in IOI Lucknow) -> 3 classes (~48% Under-Utilized)
      for (let eIdx = 0; eIdx < c.extraBtechFacs.length; eIdx++) {
        const extra = c.extraBtechFacs[eIdx];
        await createDemoTask({
          idSuffix: `${tag}-${w.key}-extra-${eIdx}-1`,
          title: `Computer Fundamentals — Architecture Tutorial (${w.label})`,
          description: `Tutorial & lab doubt support for Sem 1 B.Tech section.`,
          orgUnitId: c.btechUnitId,
          creator: c.hod,
          assignee: extra,
          taskType: TaskType.TEACHING,
          priority: TaskPriority.MEDIUM,
          status: TaskStatus.TODO,
          estimatedHours: 5,
          startDate: w.mon,
          dueDate: w.mon,
          skillNames: ["Computer Fundamentals"],
        });
        await createDemoTask({
          idSuffix: `${tag}-${w.key}-extra-${eIdx}-2`,
          title: `Computer Fundamentals — Memory & Cache Lab (${w.label})`,
          description: `Cache mapping & virtual memory guided practice.`,
          orgUnitId: c.btechUnitId,
          creator: c.hod,
          assignee: extra,
          taskType: TaskType.TEACHING,
          priority: TaskPriority.LOW,
          status: TaskStatus.TODO,
          estimatedHours: 5,
          startDate: w.wed,
          dueDate: w.wed,
          skillNames: ["Computer Fundamentals"],
        });
        await createDemoTask({
          idSuffix: `${tag}-${w.key}-extra-${eIdx}-3`,
          title: `Computer Fundamentals — Weekly Assessment Prep (${w.label})`,
          description: `Quiz remediation and practical notebook verification.`,
          orgUnitId: c.btechUnitId,
          creator: c.hod,
          assignee: extra,
          taskType: TaskType.TEACHING,
          priority: TaskPriority.LOW,
          status: TaskStatus.TODO,
          estimatedHours: 6,
          startDate: w.thu,
          dueDate: w.thu,
          skillNames: ["Computer Fundamentals", "Teaching & Pedagogy"],
        });
      }

      // -----------------------------------------------------------------------
      // F. Full Stack Development Faculty (3 classes/wk + repo prep -> UNDER-UTILIZED ~50%)
      //    (Accounts for Pune 8h leave in W1 = 32h available -> 16h planned)
      // -----------------------------------------------------------------------
      const fsdAvail = isLkoHolidayWeek ? 32 : isPne && w.key === "w1" ? 32 : 40;
      const fsdExtraHours = Math.max(6, Math.round(fsdAvail * 0.5) - 9);
      const fsdClass1 = await createDemoTask({
        idSuffix: `${tag}-${w.key}-fsd-1`,
        title: `Full Stack Dev — REST API Workshop`,
        description: `Express/Next.js API design, Zod validation, and status codes.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.fsdFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: w.key === "w1" ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.tue,
        dueDate: w.tue,
        skillNames: ["Full Stack Development", "React/Node"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-fsd-2`,
        title: `Full Stack Dev — React Hooks & State Lab`,
        description: `Custom hooks, optimistic updates, and accessibility patterns.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.fsdFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.thu,
        dueDate: w.thu,
        skillNames: ["Full Stack Development", "React/Node"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-fsd-3`,
        title: `Full Stack Dev — PostgreSQL & Prisma Schema Clinic`,
        description: `Schema modeling, indexes, and transactional queries.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.fsdFac,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.LOW,
        status: TaskStatus.TODO,
        estimatedHours: 3,
        startDate: w.fri,
        dueDate: w.fri,
        skillNames: ["Full Stack Development", "SQL"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-fsd-repo`,
        title: `Maintain FSD Capstone Starter Template — ${c.name}`,
        description: `Update TypeScript starter kit and deployment checklist for students.`,
        orgUnitId: c.btechUnitId,
        creator: c.hod,
        assignee: c.fsdFac,
        taskType: TaskType.TECH_RELATED,
        priority: TaskPriority.LOW,
        status: TaskStatus.TODO,
        estimatedHours: fsdExtraHours,
        startDate: w.mon,
        dueDate: w.wed,
        skillNames: ["Full Stack Development", "React/Node"],
      });

      if (w.key === "w1") {
        await createDemoTimesheet({
          userId: c.fsdFac.id,
          taskId: fsdClass1.id,
          workDate: w.tue,
          hoursLogged: 3,
          notes: "Delivered REST API Workshop & live CRUD demo",
          status: TimesheetStatus.DRAFT,
        });
      }

      // -----------------------------------------------------------------------
      // G. Academic Coordinator, Facility Manager, PW Skills (2), SST (2), & Centre Director
      // -----------------------------------------------------------------------
      const coordTarget = isLkoHolidayWeek ? 27 : 33; // ~82%-84% Optimal
      const coordTask = await createDemoTask({
        idSuffix: `${tag}-${w.key}-coord-tt`,
        title: `Timetable Coordination & Room Allocation — ${c.name}`,
        description: `Balance lecture hall bookings, lab swaps, and Mid-Sem invigilation roster.`,
        orgUnitId: c.coordUnitId,
        creator: c.director,
        assignee: c.coordinator,
        taskType: TaskType.OTHERS,
        priority: TaskPriority.HIGH,
        status: w.key === "w1" ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        estimatedHours: Math.round(coordTarget * 0.55),
        startDate: w.mon,
        dueDate: w.wed,
        skillNames: ["Classroom Management"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-coord-att`,
        title: `Weekly Attendance Reconciliation & Parent Alerts — ${c.name}`,
        description: `Audit Sem 1–5 attendance thresholds and notify mentors.`,
        orgUnitId: c.coordUnitId,
        creator: c.director,
        assignee: c.coordinator,
        taskType: TaskType.STUDENT_QUERY,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: coordTarget - Math.round(coordTarget * 0.55),
        startDate: w.thu,
        dueDate: w.fri,
        skillNames: ["Classroom Management", "Exam Moderation"],
      });
      if (w.key === "w1") {
        await createDemoTimesheet({
          userId: c.coordinator.id,
          taskId: coordTask.id,
          workDate: w.mon,
          hoursLogged: 4,
          notes: "Published updated Mid-Sem hall timetable",
          status: TimesheetStatus.APPROVED,
          reviewedById: c.director.id,
        });
      }

      const facTarget = isLkoHolidayWeek ? 26 : 32; // ~80% Optimal
      const facTask = await createDemoTask({
        idSuffix: `${tag}-${w.key}-fac-proj`,
        title: `Lab Projector & Smartboard Preventive Maintenance — ${c.name}`,
        description: `Inspect HDMI matrices, Wi-Fi APs, and audio across B.Tech lecture halls.`,
        orgUnitId: c.facilityUnitId,
        creator: c.director,
        assignee: c.facilityMgr,
        taskType: TaskType.TECH_RELATED,
        priority: TaskPriority.HIGH,
        status: w.key === "w1" ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        estimatedHours: Math.round(facTarget * 0.55),
        startDate: w.mon,
        dueDate: w.wed,
        skillNames: ["Facilities & Operations", "Facility Ops"],
      });
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-fac-seat`,
        title: `Mid-Sem Exam Hall Seating & Biometric Setup — ${c.name}`,
        description: `Arrange roll-number desk stickers, CCTV checks, and backup UPS test.`,
        orgUnitId: c.facilityUnitId,
        creator: c.director,
        assignee: c.facilityMgr,
        taskType: TaskType.OTHERS,
        priority: TaskPriority.HIGH,
        status: TaskStatus.TODO,
        estimatedHours: facTarget - Math.round(facTarget * 0.55),
        startDate: w.thu,
        dueDate: w.fri,
        skillNames: ["Facility Ops"],
      });
      if (w.key === "w1") {
        await createDemoTimesheet({
          userId: c.facilityMgr.id,
          taskId: facTask.id,
          workDate: w.mon,
          hoursLogged: 3.5,
          notes: "Replaced projector lamp in Hall B and tested lab UPS",
          status: TimesheetStatus.SUBMITTED,
        });
      }

      // PW Skills Member 1 (FSD) -> Optimal ~82%, PW Skills Member 2 (DA) -> Under-Utilized ~55%
      const pw1Target = isLkoHolidayWeek ? 26 : 33;
      const pw1Task = await createDemoTask({
        idSuffix: `${tag}-${w.key}-pw1`,
        title: `PW Skills FSD Bootcamp Sprint Mentoring & PR Reviews (${w.label})`,
        description: `Evaluate React/Node cohort capstone PRs and conduct live code clinics.`,
        orgUnitId: c.pwSkillsUnitId,
        creator: c.director,
        assignee: c.pwFsd,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.HIGH,
        status: w.key === "w1" ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        estimatedHours: pw1Target,
        startDate: w.mon,
        dueDate: w.fri,
        skillNames: ["Full Stack Development", "React/Node"],
      });
      if (w.key === "w1") {
        await createDemoTimesheet({
          userId: c.pwFsd.id,
          taskId: pw1Task.id,
          workDate: w.mon,
          hoursLogged: 5,
          notes: "Reviewed 14 FSD capstone pull requests",
          status: TimesheetStatus.APPROVED,
          reviewedById: c.director.id,
        });
      }

      const pw2Target = isLkoHolidayWeek ? 17 : 22; // ~55% Under-Utilized
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-pw2`,
        title: `PW Skills Data Analytics SQL & PowerBI Evaluation (${w.label})`,
        description: `Grade cohort SQL queries and conduct 1:1 dashboard review sessions.`,
        orgUnitId: c.pwSkillsUnitId,
        creator: c.director,
        assignee: c.pwDa,
        taskType: TaskType.TEACHING,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: pw2Target,
        startDate: w.tue,
        dueDate: w.fri,
        skillNames: ["Data Analytics", "SQL"],
      });

      // SST Team: Member 1 -> Optimal ~80%, Member 2 -> Under-Utilized ~52%
      const sst1Target = isLkoHolidayWeek ? 25 : 32;
      const sst1Task = await createDemoTask({
        idSuffix: `${tag}-${w.key}-sst1`,
        title: `Placement Readiness Mock Interviews — ${c.name}`,
        description: `Conduct technical + HR mock interviews and resume critiques for pre-final students.`,
        orgUnitId: c.sstUnitId,
        creator: c.director,
        assignee: c.sst1,
        taskType: TaskType.STUDENT_QUERY,
        priority: TaskPriority.HIGH,
        status: w.key === "w1" ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        estimatedHours: sst1Target,
        startDate: w.mon,
        dueDate: w.fri,
        skillNames: ["Student Success & SST", "Student Mentoring"],
      });
      if (w.key === "w1") {
        await createDemoTimesheet({
          userId: c.sst1.id,
          taskId: sst1Task.id,
          workDate: w.mon,
          hoursLogged: 4,
          notes: "Completed 8 student mock interviews",
          status: TimesheetStatus.SUBMITTED,
        });
      }

      const sst2Target = isLkoHolidayWeek ? 16 : 21; // ~52% Under-Utilized
      await createDemoTask({
        idSuffix: `${tag}-${w.key}-sst2`,
        title: `Student Grievance Follow-ups & Attendance Mentoring — ${c.name}`,
        description: `Follow up on student support tickets and parent counselling calls.`,
        orgUnitId: c.sstUnitId,
        creator: c.director,
        assignee: c.sst2,
        taskType: TaskType.STUDENT_QUERY,
        priority: TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        estimatedHours: sst2Target,
        startDate: w.mon,
        dueDate: w.thu,
        skillNames: ["Student Mentoring"],
      });

      // Centre Director -> Optimal ~80% (except PNE W1 leaves headroom for 8h same-day escalation test or keep ~80% total)
      const dirTarget = isLkoHolidayWeek ? 26 : 32;
      const dirTask = await createDemoTask({
        idSuffix: `${tag}-${w.key}-dir-ops`,
        title: `Centre Academic Quality & Placement KPI Review — ${c.name}`,
        description: `Weekly leadership review across B.Tech, PW Skills, Facilities, and SST.`,
        orgUnitId: c.centreUnitId,
        creator: academicHead,
        assignee: c.director,
        taskType: TaskType.OTHERS,
        priority: TaskPriority.HIGH,
        status: w.key === "w1" ? TaskStatus.IN_PROGRESS : TaskStatus.TODO,
        estimatedHours: dirTarget,
        startDate: w.mon,
        dueDate: w.fri,
        skillNames: ["Exam Moderation"],
      });
      if (w.key === "w1") {
        await createDemoTimesheet({
          userId: c.director.id,
          taskId: dirTask.id,
          workDate: w.mon,
          hoursLogged: 5,
          notes: `Completed ${c.name} weekly leadership sync`,
          status: TimesheetStatus.SUBMITTED,
        });
      }
    }
  }

  // 7. Showcase Scenario 2: Same-Day CRITICAL Tasks & Level-2 Escalations (Alerts!)
  const lkoUrgentTask = await createDemoTask({
    idSuffix: "lko-sameday-crit",
    title: "Urgent Mid-Sem Question Paper Replacement — Python",
    description:
      "Replace leaked Set-A Python section before afternoon examination window.",
    orgUnitId: lko.btechUnitId,
    creator: lko.hod,
    assignee: lko.pythonFac,
    taskType: TaskType.QUESTION_PAPER,
    priority: TaskPriority.CRITICAL,
    status: TaskStatus.IN_PROGRESS,
    estimatedHours: 8,
    startDate: todayUtc,
    dueDate: todayUtc,
    criticalJustification:
      "Urgent Mid-Sem paper replacement requested by Exam Cell",
    skillNames: ["Python", "Exam Moderation"],
    auditLogs: [
      {
        actorId: lko.hod.id,
        action: "CREATED",
        note: "Assigned same-day CRITICAL replacement paper task to Python Faculty — IOI Lucknow",
      },
      {
        actorId: lko.hod.id,
        action: "LEVEL_2_ESCALATION",
        note: "Same-day critical task escalated to Director — IOI Lucknow. Reason: Urgent Mid-Sem paper replacement requested by Exam Cell",
        toValue: {
          priority: "CRITICAL",
          escalatedToUserId: lko.director.id,
        },
      },
    ],
  });
  alertPayloads.push({
    id: `${DEMO_PREFIX}alert-${alertSeq++}`,
    type: AlertType.LEVEL_2_ESCALATION,
    severity: AlertSeverity.CRITICAL,
    title: `Level-2 Escalation: ${lkoUrgentTask.code} (Same-Day Critical)`,
    message: `${lko.hod.name} assigned a critical 24-hour task '${lkoUrgentTask.title}' to ${lko.pythonFac.name}. Reason: Urgent Mid-Sem paper replacement requested by Exam Cell`,
    justification: "Urgent Mid-Sem paper replacement requested by Exam Cell",
    targetUserId: lko.director.id,
    actorId: lko.hod.id,
    escalatedToUserId: lko.director.id,
    affectedUserId: lko.pythonFac.id,
    taskId: lkoUrgentTask.id,
  });

  const blrUrgentTask = await createDemoTask({
    idSuffix: "blr-sameday-crit",
    title: "Emergency Exam Hall B Invigilation Replacement",
    description:
      "Cover afternoon Mid-Sem invigilation shift after assigned proctor medical absence.",
    orgUnitId: blr.btechUnitId,
    creator: blr.hod,
    assignee: blr.dsaFac,
    taskType: TaskType.INVIGILATION,
    priority: TaskPriority.CRITICAL,
    status: TaskStatus.TODO,
    estimatedHours: 4,
    startDate: todayUtc,
    dueDate: todayUtc,
    criticalJustification:
      "Emergency Hall B invigilation coverage requested by Exam Cell",
    skillNames: ["Classroom Management"],
    auditLogs: [
      {
        actorId: blr.hod.id,
        action: "CREATED",
        note: "Assigned same-day CRITICAL invigilation duty to DSA Faculty — IOI Bangalore",
      },
      {
        actorId: blr.hod.id,
        action: "LEVEL_2_ESCALATION",
        note: "Same-day critical task escalated to Director — IOI Bangalore.",
      },
    ],
  });
  alertPayloads.push({
    id: `${DEMO_PREFIX}alert-${alertSeq++}`,
    type: AlertType.LEVEL_2_ESCALATION,
    severity: AlertSeverity.CRITICAL,
    title: `Level-2 Escalation: ${blrUrgentTask.code} (Same-Day Critical)`,
    message: `${blr.hod.name} assigned a critical 24-hour task '${blrUrgentTask.title}' to ${blr.dsaFac.name}. Reason: Emergency Hall B invigilation coverage requested by Exam Cell`,
    justification:
      "Emergency Hall B invigilation coverage requested by Exam Cell",
    targetUserId: blr.director.id,
    actorId: blr.hod.id,
    escalatedToUserId: blr.director.id,
    affectedUserId: blr.dsaFac.id,
    taskId: blrUrgentTask.id,
  });

  const pneDirEscalationTask = await createDemoTask({
    idSuffix: "pne-dir-hod-crit",
    title: "Same-Day Accreditation Board Paper Moderation Audit",
    description:
      "Compile and sign off all Pune B.Tech Mid-Sem paper audit sheets before 6 PM.",
    orgUnitId: pne.btechUnitId,
    creator: pne.director,
    assignee: pne.hod,
    taskType: TaskType.QUESTION_PAPER,
    priority: TaskPriority.CRITICAL,
    status: TaskStatus.IN_PROGRESS,
    estimatedHours: 4,
    startDate: todayUtc,
    dueDate: todayUtc,
    criticalJustification:
      "Same-day Academic Council accreditation inspection scheduled at IOI Pune",
    skillNames: ["Exam Moderation"],
    auditLogs: [
      {
        actorId: pne.director.id,
        action: "CREATED",
        note: "Assigned same-day CRITICAL audit task to HOD — IOI Pune",
      },
      {
        actorId: pne.director.id,
        action: "LEVEL_2_ESCALATION",
        note: "Escalated upward to Academic Head (PW-IOI Global).",
      },
    ],
  });
  alertPayloads.push({
    id: `${DEMO_PREFIX}alert-${alertSeq++}`,
    type: AlertType.LEVEL_2_ESCALATION,
    severity: AlertSeverity.CRITICAL,
    title: `Level-2 Escalation: ${pneDirEscalationTask.code} (Director -> Academic Head)`,
    message: `${pne.director.name} assigned a critical 24-hour task '${pneDirEscalationTask.title}' to ${pne.hod.name}. Reason: Same-day Academic Council accreditation inspection scheduled at IOI Pune`,
    justification:
      "Same-day Academic Council accreditation inspection scheduled at IOI Pune",
    targetUserId: academicHead.id,
    actorId: pne.director.id,
    escalatedToUserId: academicHead.id,
    affectedUserId: pne.hod.id,
    taskId: pneDirEscalationTask.id,
  });

  // 8. Showcase Scenario 3: Academic Coordinator Same-Day Class Rule (PENDING_APPROVAL for HOD + Director Notification)
  const coordSameDayClass = await createDemoTask({
    idSuffix: "lko-coord-sameday-class",
    title: "Same-Day Remedial Java Collections Session — Batch A",
    description:
      "Unscheduled same-day remedial Java class requested by Academic Coordinator for Sem 2 students.",
    orgUnitId: lko.btechUnitId,
    creator: lko.coordinator,
    assignee: lko.javaFac,
    taskType: TaskType.TEACHING,
    priority: TaskPriority.CRITICAL,
    status: TaskStatus.TODO,
    estimatedHours: 3,
    startDate: todayUtc,
    dueDate: todayUtc,
    approvalStatus: TaskApprovalStatus.PENDING_APPROVAL,
    requiresManagerApproval: true,
    pendingApproverId: lko.hod.id,
    criticalJustification:
      "Auto-flagged CRITICAL due to same-day class deadline; awaiting HOD approval",
    skillNames: ["Java", "Classroom Management"],
    auditLogs: [
      {
        actorId: lko.coordinator.id,
        action: "CREATED",
        note: "Academic Coordinator scheduled same-day TEACHING class; pending HOD approval.",
      },
      {
        actorId: lko.coordinator.id,
        action: "LEVEL_2_ESCALATION",
        note: "Same-day critical class auto-flagged CRITICAL; awaiting HOD approval (HOD — IOI Lucknow) and notified Director — IOI Lucknow.",
      },
    ],
  });
  alertPayloads.push(
    {
      id: `${DEMO_PREFIX}alert-${alertSeq++}`,
      type: AlertType.EXTERNAL_TASK_APPROVAL,
      severity: AlertSeverity.CRITICAL,
      title: `HOD Approval Required: "${coordSameDayClass.title}" (Same-Day Critical Class)`,
      message: `${lko.coordinator.name} scheduled a same-day critical class "${coordSameDayClass.title}" for ${lko.javaFac.name} (due ${formatIsoDate(todayUtc)}). HOD approval is required before activation.`,
      targetUserId: lko.hod.id,
      actorId: lko.coordinator.id,
      affectedUserId: lko.javaFac.id,
      taskId: coordSameDayClass.id,
    },
    {
      id: `${DEMO_PREFIX}alert-${alertSeq++}`,
      type: AlertType.LEVEL_2_ESCALATION,
      severity: AlertSeverity.CRITICAL,
      title: `Same-Day Critical Task: ${coordSameDayClass.code} (CRITICAL)`,
      message: `Same-day critical class '${coordSameDayClass.title}' (Teaching) was assigned by ${lko.coordinator.name} to ${lko.javaFac.name} with deadline today (${formatIsoDate(todayUtc)}). Priority was auto-flagged as CRITICAL and requires HOD approval (${lko.hod.name}) before activation.`,
      justification:
        "Same-day critical class deadline triggered HOD approval & Director upward alert",
      targetUserId: lko.director.id,
      actorId: lko.coordinator.id,
      escalatedToUserId: lko.director.id,
      affectedUserId: lko.javaFac.id,
      taskId: coordSameDayClass.id,
    }
  );

  // 9. Showcase Scenario 4: Self-Created Tasks in PENDING_APPROVAL + Auto-Approved Student Query Example
  await createDemoTask({
    idSuffix: "lko-self-java",
    title: "Extra Doubt-Clearing Session — Java",
    description:
      "Self-proposed evening Java Streams & OOP doubt-clearing clinic ahead of Mid-Sem.",
    orgUnitId: lko.btechUnitId,
    creator: lko.javaFac,
    assignee: lko.javaFac,
    taskType: TaskType.TEACHING,
    priority: TaskPriority.MEDIUM,
    status: TaskStatus.TODO,
    estimatedHours: 3,
    startDate: nextTue,
    dueDate: nextWed,
    approvalStatus: TaskApprovalStatus.PENDING_APPROVAL,
    pendingApproverId: lko.hod.id,
    skillNames: ["Java"],
    auditLogs: [
      {
        actorId: lko.javaFac.id,
        action: "CREATED",
        note: "Self-task created and submitted for HOD approval (Teaching auto-approve disabled).",
      },
    ],
  });

  await createDemoTask({
    idSuffix: "lko-self-fac-wifi",
    title: "Lab Wi-Fi Diagnostics & Access Point Reset",
    description:
      "Self-created maintenance task to inspect B.Tech Floor-2 Wi-Fi drops during coding labs.",
    orgUnitId: lko.facilityUnitId,
    creator: lko.facilityMgr,
    assignee: lko.facilityMgr,
    taskType: TaskType.TECH_RELATED,
    priority: TaskPriority.HIGH,
    status: TaskStatus.TODO,
    estimatedHours: 3,
    startDate: nextMon,
    dueDate: nextTue,
    approvalStatus: TaskApprovalStatus.PENDING_APPROVAL,
    pendingApproverId: lko.director.id,
    skillNames: ["Facility Ops"],
    auditLogs: [
      {
        actorId: lko.facilityMgr.id,
        action: "CREATED",
        note: "Self-task created and routed to Director — IOI Lucknow for approval.",
      },
    ],
  });

  await createDemoTask({
    idSuffix: "pne-self-py",
    title: "Weekend Competitive Python Prep Clinic",
    description:
      "Self-proposed Sem 1 coding revision clinic requested by Python Faculty — IOI Pune.",
    orgUnitId: pne.btechUnitId,
    creator: pne.pythonFac,
    assignee: pne.pythonFac,
    taskType: TaskType.TEACHING,
    priority: TaskPriority.MEDIUM,
    status: TaskStatus.TODO,
    estimatedHours: 2,
    startDate: nextThu,
    dueDate: nextFri,
    approvalStatus: TaskApprovalStatus.PENDING_APPROVAL,
    pendingApproverId: pne.hod.id,
    skillNames: ["Python"],
    auditLogs: [
      {
        actorId: pne.pythonFac.id,
        action: "CREATED",
        note: "Self-task submitted to HOD — IOI Pune approval queue.",
      },
    ],
  });

  // Auto-approved self-task via HOD's STUDENT_QUERY AutoApprovalRule
  await createDemoTask({
    idSuffix: "lko-self-autoquery",
    title: "DSA Office Hours — Sem 3 Student Queries",
    description:
      "Student query support hours automatically approved under HOD Student Query rule.",
    orgUnitId: lko.btechUnitId,
    creator: lko.dsaFac,
    assignee: lko.dsaFac,
    taskType: TaskType.STUDENT_QUERY,
    priority: TaskPriority.LOW,
    status: TaskStatus.IN_PROGRESS,
    estimatedHours: 2,
    startDate: nextMon,
    dueDate: nextMon,
    approvalStatus: TaskApprovalStatus.APPROVED,
    approvedById: lko.hod.id,
    skillNames: ["DSA"],
    auditLogs: [
      {
        actorId: lko.dsaFac.id,
        action: "CREATED",
        note: "Self-task created (Auto-approved via manager rule for Student Query)",
      },
      {
        actorId: lko.dsaFac.id,
        action: "TASK_APPROVED",
        note: "Auto-approved via manager rule for Student Query",
      },
    ],
  });

  // 10. Showcase Scenario 5: Overdue Tasks (triggers Smart Assign Overdue Risk Penalty & Overload Alerts)
  const overdueLko = await createDemoTask({
    idSuffix: "lko-overdue-dsa",
    title: "CT-1 Coding Assignment Grading Backlog — DSA",
    description:
      "Pending grading of 42 Sem 3 recursion submissions (overdue 2 days).",
    orgUnitId: lko.btechUnitId,
    creator: lko.hod,
    assignee: lko.dsaFac,
    taskType: TaskType.OTHERS,
    priority: TaskPriority.HIGH,
    status: TaskStatus.IN_PROGRESS,
    estimatedHours: 3,
    startDate: fourDaysAgo,
    dueDate: twoDaysAgo,
    skillNames: ["DSA", "Exam Moderation"],
    auditLogs: [
      {
        actorId: lko.hod.id,
        action: "CREATED",
        note: "Assigned CT-1 grading backlog; flagged overdue for Smart Assign risk visibility.",
      },
    ],
  });

  const overdueBlr = await createDemoTask({
    idSuffix: "blr-overdue-dsa",
    title: "Algorithm Lab Evaluation Rubric Update",
    description:
      "Finalize standardized grading checklist across Graph lab exercises.",
    orgUnitId: blr.btechUnitId,
    creator: blr.hod,
    assignee: blr.dsaFac,
    taskType: TaskType.QUESTION_PAPER,
    priority: TaskPriority.HIGH,
    status: TaskStatus.IN_PROGRESS,
    estimatedHours: 3,
    startDate: fourDaysAgo,
    dueDate: twoDaysAgo,
    skillNames: ["DSA", "Exam Moderation"],
  });

  const overdueNoi = await createDemoTask({
    idSuffix: "noi-overdue-py",
    title: "Pandas Assignment Plagiarism & Test Audit",
    description:
      "Audit automated pytest scores for Sem 1 Python batch.",
    orgUnitId: noi.btechUnitId,
    creator: noi.hod,
    assignee: noi.pythonFac,
    taskType: TaskType.TECH_RELATED,
    priority: TaskPriority.MEDIUM,
    status: TaskStatus.IN_PROGRESS,
    estimatedHours: 3,
    startDate: fourDaysAgo,
    dueDate: twoDaysAgo,
    skillNames: ["Python"],
  });

  // Add realistic OVERLOAD & DEADLINE_RISK alerts so /alerts shows full operational mix
  alertPayloads.push(
    {
      id: `${DEMO_PREFIX}alert-${alertSeq++}`,
      type: AlertType.OVERLOAD,
      severity: AlertSeverity.CRITICAL,
      title: `Overload Warning: ${lko.dsaFac.name}`,
      message: `${lko.dsaFac.name} exceeds 120% planned utilization this week due to DSA classes, CT-2 papers, and Hall A invigilation.`,
      targetUserId: lko.hod.id,
      affectedUserId: lko.dsaFac.id,
      taskId: overdueLko.id,
    },
    {
      id: `${DEMO_PREFIX}alert-${alertSeq++}`,
      type: AlertType.DEADLINE_RISK,
      severity: AlertSeverity.WARNING,
      title: `Overdue Task: ${overdueBlr.code}`,
      message: `${overdueBlr.title} (${blr.dsaFac.name}) passed deadline (${formatIsoDate(twoDaysAgo)}) and remains IN_PROGRESS.`,
      targetUserId: blr.hod.id,
      affectedUserId: blr.dsaFac.id,
      taskId: overdueBlr.id,
    },
    {
      id: `${DEMO_PREFIX}alert-${alertSeq++}`,
      type: AlertType.OVERLOAD,
      severity: AlertSeverity.WARNING,
      title: `Overload Watch: ${noi.dsaFac.name}`,
      message: `${noi.dsaFac.name} is above 115% planned load across this week and next week.`,
      targetUserId: noi.hod.id,
      affectedUserId: noi.dsaFac.id,
      taskId: overdueNoi.id,
    }
  );

  await prisma.alert.createMany({ data: alertPayloads });

  // Summary output
  const [userCount, orgCount, roleCount, demoTaskCount, totalTasks, demoTsCount, demoLeaveCount, demoHolidayCount, demoAlertCount] =
    await Promise.all([
      prisma.user.count(),
      prisma.orgUnit.count(),
      prisma.roleDefinition.count(),
      prisma.task.count({ where: { id: { startsWith: DEMO_PREFIX } } }),
      prisma.task.count(),
      prisma.timesheet.count({ where: { id: { startsWith: DEMO_PREFIX } } }),
      prisma.leave.count({ where: { id: { startsWith: DEMO_PREFIX } } }),
      prisma.holiday.count({ where: { id: { startsWith: DEMO_PREFIX } } }),
      prisma.alert.count({ where: { id: { startsWith: DEMO_PREFIX } } }),
    ]);

  console.log("Demo data seed complete (hierarchy & users preserved):", {
    preservedUsers: userCount,
    preservedOrgUnits: orgCount,
    preservedRoles: roleCount,
    demoTasksCreated: demoTaskCount,
    totalTasksInDb: totalTasks,
    demoTimesheetsCreated: demoTsCount,
    demoLeavesCreated: demoLeaveCount,
    demoHolidaysCreated: demoHolidayCount,
    demoAlertsCreated: demoAlertCount,
    lkoHolidayDate: formatIsoDate(lkoHolidayDate),
    thisWeek: `${formatIsoDate(thisMon)}..${formatIsoDate(thisFri)}`,
    nextWeek: `${formatIsoDate(nextMon)}..${formatIsoDate(nextFri)}`,
  });
}

main()
  .catch((err) => {
    console.error("Error running seed:demo:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
