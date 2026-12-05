import { OrgUnitType, PrismaClient, SystemRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const CENTRES: Array<{
  code: string;
  slug: string;
  city: string;
  name: string;
  description: string;
}> = [
  {
    code: "LKO",
    slug: "lko",
    city: "Lucknow",
    name: "IOI Lucknow",
    description: "Lucknow Campus — Replicated 4-Centre Structure",
  },
  {
    code: "BLR",
    slug: "blr",
    city: "Bangalore",
    name: "IOI Bangalore",
    description: "Bangalore Campus — Replicated 4-Centre Structure",
  },
  {
    code: "PNE",
    slug: "pne",
    city: "Pune",
    name: "IOI Pune",
    description: "Pune Campus — Replicated 4-Centre Structure",
  },
  {
    code: "NOI",
    slug: "noi",
    city: "Noida",
    name: "IOI Noida",
    description: "Noida Campus — Replicated 4-Centre Structure",
  },
];

const BTECH_DOMAIN_FACULTIES: Array<{
  slug: string;
  title: string;
  specialization: string;
  skills: Array<[string, number]>;
}> = [
  {
    slug: "python",
    title: "Python Faculty",
    specialization: "Python",
    skills: [
      ["Python", 5],
      ["Teaching & Pedagogy", 5],
    ],
  },
  {
    slug: "java",
    title: "Java Faculty",
    specialization: "Java",
    skills: [
      ["Java", 5],
      ["Teaching & Pedagogy", 5],
    ],
  },
  {
    slug: "dsa",
    title: "DSA Faculty",
    specialization: "DSA",
    skills: [
      ["DSA", 5],
      ["Teaching & Pedagogy", 5],
    ],
  },
  {
    slug: "cf",
    title: "Computer Fundamentals Faculty",
    specialization: "Computer Fundamentals",
    skills: [
      ["Computer Fundamentals", 5],
      ["Teaching & Pedagogy", 4],
    ],
  },
  {
    slug: "fsd",
    title: "Full Stack Development Faculty",
    specialization: "Full Stack Development",
    skills: [
      ["Full Stack Development", 5],
      ["Teaching & Pedagogy", 5],
    ],
  },
];

async function main() {
  console.log(
    "Idempotently seeding PW-IOI 4-Centre replicated workspace (preserving existing operational data)..."
  );

  const passwordHash = await bcrypt.hash("Password123!", 10);

  // =========================================================================
  // 1. ROLE DEFINITIONS (HIERARCHICAL TREE)
  // =========================================================================
  const roleDefsByCode: Record<string, string> = {};

  const roleTreeSpecs: Array<{
    code: string;
    name: string;
    basePermission: SystemRole;
    parentCode: string | null;
    departmentOrTrack: string | null;
    specialization: string | null;
    isSystem: boolean;
  }> = [
    {
      code: "ROLE-ACAD-HEAD",
      name: "Academic Head",
      basePermission: SystemRole.ACADEMIC_HEAD,
      parentCode: null,
      departmentOrTrack: "Global Leadership",
      specialization: null,
      isSystem: true,
    },
    {
      code: "ROLE-DIRECTOR",
      name: "Director",
      basePermission: SystemRole.DIRECTOR,
      parentCode: "ROLE-ACAD-HEAD",
      departmentOrTrack: "Centre Leadership",
      specialization: null,
      isSystem: true,
    },
    {
      code: "ROLE-HOD",
      name: "HOD",
      basePermission: SystemRole.HOD,
      parentCode: "ROLE-DIRECTOR",
      departmentOrTrack: "B.Tech Academics",
      specialization: null,
      isSystem: true,
    },
    {
      code: "ROLE-COORDINATOR",
      name: "Academic Coordinator",
      basePermission: SystemRole.ACADEMIC_COORDINATOR,
      parentCode: "ROLE-DIRECTOR",
      departmentOrTrack: "Academic Coordination",
      specialization: null,
      isSystem: true,
    },
    {
      code: "ROLE-FACULTY",
      name: "Faculty",
      basePermission: SystemRole.FACULTY,
      parentCode: "ROLE-HOD",
      departmentOrTrack: "B.Tech Academics",
      specialization: "Python / Java / DSA / CF / FSD",
      isSystem: true,
    },
    {
      code: "ROLE-PWSKILLS-FACULTY",
      name: "PW Skills Team Member",
      basePermission: SystemRole.FACULTY,
      parentCode: "ROLE-DIRECTOR",
      departmentOrTrack: "PW Skills",
      specialization: "Full Stack Development / Data Analytics",
      isSystem: true,
    },
    {
      code: "ROLE-FACILITY-MGR",
      name: "Facility Manager",
      basePermission: SystemRole.FACILITY_MANAGER,
      parentCode: "ROLE-DIRECTOR",
      departmentOrTrack: "Facilities & Operations",
      specialization: null,
      isSystem: true,
    },
    {
      code: "ROLE-SST-TEAM",
      name: "SST Team",
      basePermission: SystemRole.SST_MEMBER,
      parentCode: "ROLE-DIRECTOR",
      departmentOrTrack: "SST Team",
      specialization: null,
      isSystem: true,
    },
    {
      code: "ROLE-SST-MEMBER",
      name: "SST Team Member",
      basePermission: SystemRole.SST_MEMBER,
      parentCode: "ROLE-SST-TEAM",
      departmentOrTrack: "SST Team",
      specialization: null,
      isSystem: true,
    },
  ];

  for (const r of roleTreeSpecs) {
    const parentRoleId = r.parentCode ? roleDefsByCode[r.parentCode] : null;
    const upserted = await prisma.roleDefinition.upsert({
      where: { code: r.code },
      create: {
        code: r.code,
        name: r.name,
        basePermission: r.basePermission,
        parentRoleId,
        departmentOrTrack: r.departmentOrTrack,
        specialization: r.specialization,
        isSystem: r.isSystem,
      },
      update: {
        name: r.name,
        basePermission: r.basePermission,
        parentRoleId,
        departmentOrTrack: r.departmentOrTrack,
        specialization: r.specialization,
        isSystem: r.isSystem,
      },
    });
    roleDefsByCode[r.code] = upserted.id;
  }

  // =========================================================================
  // 2. CORE SKILL CATALOG (for Smart Assign)
  // =========================================================================
  const skillsByName: Record<string, string> = {};
  const skillSpecs: Array<[string, string]> = [
    ["DSA", "B.Tech Core"],
    ["Python", "B.Tech Core"],
    ["Java", "B.Tech Core"],
    ["Computer Fundamentals", "B.Tech Core"],
    ["Full Stack Development", "PW Skills"],
    ["Data Analytics", "PW Skills"],
    ["Teaching & Pedagogy", "Academics"],
    ["Facilities & Operations", "Operations"],
    ["Student Success & SST", "SST"],
  ];

  for (const [name, category] of skillSpecs) {
    const upserted = await prisma.skill.upsert({
      where: { name },
      create: { name, category },
      update: { category },
    });
    skillsByName[name] = upserted.id;
  }

  // =========================================================================
  // 3. GLOBAL ROOT + REPLICATED 4-CENTRE ORG HIERARCHY & ACCOUNTS
  // =========================================================================
  async function upsertOrgUnit(input: {
    code: string;
    name: string;
    type: OrgUnitType;
    parentId: string | null;
    description: string;
    leadId?: string | null;
  }) {
    return prisma.orgUnit.upsert({
      where: { code: input.code },
      create: {
        code: input.code,
        name: input.name,
        type: input.type,
        parentId: input.parentId,
        description: input.description,
        ...(input.leadId !== undefined ? { leadId: input.leadId } : {}),
      },
      update: {
        name: input.name,
        type: input.type,
        parentId: input.parentId,
        description: input.description,
        ...(input.leadId !== undefined ? { leadId: input.leadId } : {}),
      },
    });
  }

  const rootOrg = await upsertOrgUnit({
    code: "ORG-PWIOI",
    name: "PW-IOI",
    type: OrgUnitType.ORGANIZATION,
    parentId: null,
    description: "Physics Wallah Institute of Innovation — National Network",
  });

  const existingEmployeeCodes = new Set(
    (await prisma.user.findMany({ select: { employeeCode: true } })).map(
      (u) => u.employeeCode
    )
  );
  let nextEmpNumber = 1;
  const formatEmpCode = () =>
    `PW-${String(nextEmpNumber++).padStart(3, "0")}`;

  const allocateEmployeeCode = (preferred: string): string => {
    if (!existingEmployeeCodes.has(preferred)) {
      existingEmployeeCodes.add(preferred);
      return preferred;
    }
    while (
      existingEmployeeCodes.has(`PW-${String(nextEmpNumber).padStart(3, "0")}`)
    ) {
      nextEmpNumber++;
    }
    const code = `PW-${String(nextEmpNumber++).padStart(3, "0")}`;
    existingEmployeeCodes.add(code);
    return code;
  };

  async function upsertSeedUser(input: {
    preferredCode: string;
    email: string;
    name: string;
    systemRole: SystemRole;
    roleDefinitionId: string;
    specialization: string;
    designation: string;
    primaryCentreId: string | null;
    managerId: string | null;
  }) {
    const existing = await prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });

    if (existing) {
      return prisma.user.update({
        where: { id: existing.id },
        data: {
          name: input.name,
          passwordHash,
          systemRole: input.systemRole,
          roleDefinitionId: input.roleDefinitionId,
          specialization: input.specialization,
          designation: input.designation,
          isActive: true,
          dailyCapacityHours: 8.0,
          workingDays: [1, 2, 3, 4, 5],
          primaryCentreId: input.primaryCentreId,
          managerId: input.managerId,
        },
      });
    }

    return prisma.user.create({
      data: {
        employeeCode: allocateEmployeeCode(input.preferredCode),
        email: input.email,
        name: input.name,
        passwordHash,
        systemRole: input.systemRole,
        roleDefinitionId: input.roleDefinitionId,
        specialization: input.specialization,
        designation: input.designation,
        isActive: true,
        dailyCapacityHours: 8.0,
        workingDays: [1, 2, 3, 4, 5],
        primaryCentreId: input.primaryCentreId,
        managerId: input.managerId,
      },
    });
  }

  async function upsertPrimaryMembership(
    userId: string,
    orgUnitId: string,
    roleInTeam: string
  ) {
    await prisma.teamMembership.upsert({
      where: { userId_orgUnitId: { userId, orgUnitId } },
      create: {
        userId,
        orgUnitId,
        allocationPercent: 100,
        isPrimary: true,
        roleInTeam,
      },
      update: {
        allocationPercent: 100,
        isPrimary: true,
        roleInTeam,
      },
    });
  }

  async function assignUserSkills(
    userId: string,
    entries: Array<[string, number]>
  ) {
    for (const [skillName, proficiency] of entries) {
      const skillId = skillsByName[skillName];
      if (!skillId) continue;
      await prisma.userSkill.upsert({
        where: { userId_skillId: { userId, skillId } },
        create: { userId, skillId, proficiency },
        update: { proficiency },
      });
    }
  }

  // Global Academic Head (PW-001)
  const academicHead = await upsertSeedUser({
    preferredCode: formatEmpCode(),
    email: "academic.head@pwioi.edu",
    name: "Academic Head",
    systemRole: SystemRole.ACADEMIC_HEAD,
    roleDefinitionId: roleDefsByCode["ROLE-ACAD-HEAD"],
    specialization: "Global Academic Governance",
    designation: "Academic Head — PW-IOI Global",
    primaryCentreId: null,
    managerId: null,
  });

  await upsertPrimaryMembership(academicHead.id, rootOrg.id, "Academic Head");

  await prisma.orgUnit.update({
    where: { id: rootOrg.id },
    data: { leadId: academicHead.id },
  });

  // Replicate identical structure inside each of the 4 Centres
  for (const centre of CENTRES) {
    const centreUnit = await upsertOrgUnit({
      code: `CTR-${centre.code}`,
      name: centre.name,
      type: OrgUnitType.CENTRE,
      parentId: rootOrg.id,
      description: centre.description,
    });

    // 1. Centre Director (reports directly to Academic Head)
    const director = await upsertSeedUser({
      preferredCode: formatEmpCode(),
      email: `director.${centre.slug}@pwioi.edu`,
      name: `Director — ${centre.name}`,
      systemRole: SystemRole.DIRECTOR,
      roleDefinitionId: roleDefsByCode["ROLE-DIRECTOR"],
      specialization: "Centre Leadership",
      designation: `Centre Director — ${centre.name}`,
      primaryCentreId: centreUnit.id,
      managerId: academicHead.id,
    });

    await prisma.orgUnit.update({
      where: { id: centreUnit.id },
      data: { leadId: director.id },
    });

    await upsertPrimaryMembership(director.id, centreUnit.id, "Centre Director");

    // Verticals under this Centre
    const btechUnit = await upsertOrgUnit({
      code: `UNIT-${centre.code}-BTECH`,
      name: `B.Tech Academics — ${centre.name}`,
      type: OrgUnitType.VERTICAL,
      parentId: centreUnit.id,
      description: `${centre.name} B.Tech Core Curriculum & 5 Domain Faculties`,
    });

    const coordUnit = await upsertOrgUnit({
      code: `UNIT-${centre.code}-COORD`,
      name: `Academic Coordination — ${centre.name}`,
      type: OrgUnitType.VERTICAL,
      parentId: centreUnit.id,
      description: `${centre.name} Academic Operations & Scheduling`,
    });

    const facilityUnit = await upsertOrgUnit({
      code: `UNIT-${centre.code}-FAC`,
      name: `Facilities & Operations — ${centre.name}`,
      type: OrgUnitType.VERTICAL,
      parentId: centreUnit.id,
      description: `${centre.name} Campus Infrastructure & Lab Operations`,
    });

    const pwSkillsUnit = await upsertOrgUnit({
      code: `UNIT-${centre.code}-PWSKILLS`,
      name: `PW Skills — ${centre.name}`,
      type: OrgUnitType.VERTICAL,
      parentId: centreUnit.id,
      leadId: director.id,
      description: `${centre.name} PW Skills Team (Full Stack Development & Data Analytics)`,
    });

    const sstUnit = await upsertOrgUnit({
      code: `UNIT-${centre.code}-SST`,
      name: `SST Team — ${centre.name}`,
      type: OrgUnitType.VERTICAL,
      parentId: centreUnit.id,
      leadId: director.id,
      description: `${centre.name} Student Success Team (2 Members)`,
    });

    // 2a. HOD (reports to Centre Director)
    const hod = await upsertSeedUser({
      preferredCode: formatEmpCode(),
      email: `hod.${centre.slug}@pwioi.edu`,
      name: `HOD — ${centre.name}`,
      systemRole: SystemRole.HOD,
      roleDefinitionId: roleDefsByCode["ROLE-HOD"],
      specialization: "B.Tech Academics",
      designation: `HOD — ${centre.name}`,
      primaryCentreId: centreUnit.id,
      managerId: director.id,
    });

    await prisma.orgUnit.update({
      where: { id: btechUnit.id },
      data: { leadId: hod.id },
    });

    await upsertPrimaryMembership(hod.id, btechUnit.id, "Head of Department");
    await assignUserSkills(hod.id, [
      ["DSA", 5],
      ["Teaching & Pedagogy", 5],
    ]);

    // 2b. Academic Coordinator (reports to Centre Director)
    const coordinator = await upsertSeedUser({
      preferredCode: formatEmpCode(),
      email: `coordinator.${centre.slug}@pwioi.edu`,
      name: `Academic Coordinator — ${centre.name}`,
      systemRole: SystemRole.ACADEMIC_COORDINATOR,
      roleDefinitionId: roleDefsByCode["ROLE-COORDINATOR"],
      specialization: "Academic Scheduling & Coordination",
      designation: `Academic Coordinator — ${centre.name}`,
      primaryCentreId: centreUnit.id,
      managerId: director.id,
    });

    await prisma.orgUnit.update({
      where: { id: coordUnit.id },
      data: { leadId: coordinator.id },
    });

    await upsertPrimaryMembership(
      coordinator.id,
      coordUnit.id,
      "Academic Coordinator"
    );
    await assignUserSkills(coordinator.id, [["Teaching & Pedagogy", 4]]);

    // 2c. Facility Manager (reports to Centre Director)
    const facilityMgr = await upsertSeedUser({
      preferredCode: formatEmpCode(),
      email: `facility.${centre.slug}@pwioi.edu`,
      name: `Facility Manager — ${centre.name}`,
      systemRole: SystemRole.FACILITY_MANAGER,
      roleDefinitionId: roleDefsByCode["ROLE-FACILITY-MGR"],
      specialization: "Campus Facilities & Labs",
      designation: `Facility Manager — ${centre.name}`,
      primaryCentreId: centreUnit.id,
      managerId: director.id,
    });

    await prisma.orgUnit.update({
      where: { id: facilityUnit.id },
      data: { leadId: facilityMgr.id },
    });

    await upsertPrimaryMembership(
      facilityMgr.id,
      facilityUnit.id,
      "Facility Manager"
    );
    await assignUserSkills(facilityMgr.id, [["Facilities & Operations", 5]]);

    // 2d. PW Skills Team (2 Members, both reporting to Centre Director)
    const pwSkillsMembers: Array<{
      emailPrefix: string;
      name: string;
      specialization: string;
      skills: Array<[string, number]>;
    }> = [
      {
        emailPrefix: "pwskills.fsd",
        name: `PW Skills Member 1 (FSD) — ${centre.name}`,
        specialization: "Full Stack Development",
        skills: [["Full Stack Development", 5]],
      },
      {
        emailPrefix: "pwskills.da",
        name: `PW Skills Member 2 (Data Analytics) — ${centre.name}`,
        specialization: "Data Analytics",
        skills: [["Data Analytics", 5]],
      },
    ];

    for (const member of pwSkillsMembers) {
      const upserted = await upsertSeedUser({
        preferredCode: formatEmpCode(),
        email: `${member.emailPrefix}.${centre.slug}@pwioi.edu`,
        name: member.name,
        systemRole: SystemRole.FACULTY,
        roleDefinitionId: roleDefsByCode["ROLE-PWSKILLS-FACULTY"],
        specialization: member.specialization,
        designation: member.name,
        primaryCentreId: centreUnit.id,
        managerId: director.id,
      });
      await upsertPrimaryMembership(
        upserted.id,
        pwSkillsUnit.id,
        "PW Skills Team Member"
      );
      await assignUserSkills(upserted.id, member.skills);
    }

    // 2e. SST Team (2 Members, both reporting to Centre Director)
    const sstMembers: Array<{
      idx: 1 | 2;
      specialization: string;
    }> = [
      { idx: 1, specialization: "Student Mentoring & Success" },
      { idx: 2, specialization: "Placement & Career Readiness" },
    ];

    for (const member of sstMembers) {
      const upserted = await upsertSeedUser({
        preferredCode: formatEmpCode(),
        email: `sst.member${member.idx}.${centre.slug}@pwioi.edu`,
        name: `SST Member ${member.idx} — ${centre.name}`,
        systemRole: SystemRole.SST_MEMBER,
        roleDefinitionId: roleDefsByCode["ROLE-SST-MEMBER"],
        specialization: member.specialization,
        designation: `SST Member ${member.idx} — ${centre.name}`,
        primaryCentreId: centreUnit.id,
        managerId: director.id,
      });
      await upsertPrimaryMembership(
        upserted.id,
        sstUnit.id,
        `SST Member ${member.idx}`
      );
      await assignUserSkills(upserted.id, [["Student Success & SST", 5]]);
    }

    // 3. 5 Domain Faculties (all 5 reporting directly to Centre HOD)
    for (const fac of BTECH_DOMAIN_FACULTIES) {
      const upserted = await upsertSeedUser({
        preferredCode: formatEmpCode(),
        email: `faculty.${fac.slug}.${centre.slug}@pwioi.edu`,
        name: `${fac.title} — ${centre.name}`,
        systemRole: SystemRole.FACULTY,
        roleDefinitionId: roleDefsByCode["ROLE-FACULTY"],
        specialization: fac.specialization,
        designation: `${fac.title} — ${centre.name}`,
        primaryCentreId: centreUnit.id,
        managerId: hod.id,
      });
      await upsertPrimaryMembership(upserted.id, btechUnit.id, fac.title);
      await assignUserSkills(upserted.id, fac.skills);
    }
  }

  console.log("Idempotent PW-IOI 4-centre seed complete:", {
    roleDefinitions: await prisma.roleDefinition.count(),
    orgUnits: await prisma.orgUnit.count(),
    users: await prisma.user.count(),
    teamMemberships: await prisma.teamMembership.count(),
    skills: await prisma.skill.count(),
    tasks: await prisma.task.count(),
    timesheets: await prisma.timesheet.count(),
    leaves: await prisma.leave.count(),
    alerts: await prisma.alert.count(),
  });
}

main()
  .catch((err) => {
    console.error("Error seeding Phase 9 replicated 4-centre database:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
