import { OrgUnitType, PrismaClient, SystemRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function clearDatabase() {
  await prisma.alert.deleteMany();
  await prisma.taskAuditLog.deleteMany();
  await prisma.timesheet.deleteMany();
  await prisma.taskAssignee.deleteMany();
  await prisma.taskSkill.deleteMany();
  await prisma.task.deleteMany();
  await prisma.autoApprovalRule.deleteMany();
  await prisma.leave.deleteMany();
  await prisma.holiday.deleteMany();
  await prisma.userSkill.deleteMany();
  await prisma.skill.deleteMany();
  await prisma.teamMembership.deleteMany();

  await prisma.orgUnit.updateMany({
    data: { leadId: null, parentId: null },
  });
  await prisma.user.updateMany({
    data: { managerId: null, primaryCentreId: null, roleDefinitionId: null },
  });
  await prisma.roleDefinition.updateMany({
    data: { parentRoleId: null },
  });

  await prisma.orgUnit.deleteMany();
  await prisma.user.deleteMany();
  await prisma.roleDefinition.deleteMany();
}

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
  console.log("Resetting and seeding clean PW-IOI 4-Centre replicated workspace...");
  await clearDatabase();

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
    const created = await prisma.roleDefinition.create({
      data: {
        code: r.code,
        name: r.name,
        basePermission: r.basePermission,
        parentRoleId: r.parentCode ? roleDefsByCode[r.parentCode] : null,
        departmentOrTrack: r.departmentOrTrack,
        specialization: r.specialization,
        isSystem: r.isSystem,
      },
    });
    roleDefsByCode[r.code] = created.id;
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
    const created = await prisma.skill.create({ data: { name, category } });
    skillsByName[name] = created.id;
  }

  // =========================================================================
  // 3. GLOBAL ROOT + REPLICATED 4-CENTRE ORG HIERARCHY & ACCOUNTS
  // =========================================================================
  const rootOrg = await prisma.orgUnit.create({
    data: {
      code: "ORG-PWIOI",
      name: "PW-IOI",
      type: OrgUnitType.ORGANIZATION,
      parentId: null,
      description: "Physics Wallah Institute of Innovation — National Network",
    },
  });

  let nextEmpNumber = 1;
  const formatEmpCode = () =>
    `PW-${String(nextEmpNumber++).padStart(3, "0")}`;

  async function assignUserSkills(
    userId: string,
    entries: Array<[string, number]>
  ) {
    for (const [skillName, proficiency] of entries) {
      const skillId = skillsByName[skillName];
      if (!skillId) continue;
      await prisma.userSkill.create({
        data: { userId, skillId, proficiency },
      });
    }
  }

  // Global Academic Head (PW-001)
  const academicHead = await prisma.user.create({
    data: {
      employeeCode: formatEmpCode(),
      email: "academic.head@pwioi.edu",
      name: "Academic Head",
      passwordHash,
      systemRole: SystemRole.ACADEMIC_HEAD,
      roleDefinitionId: roleDefsByCode["ROLE-ACAD-HEAD"],
      specialization: "Global Academic Governance",
      designation: "Academic Head — PW-IOI Global",
      dailyCapacityHours: 8.0,
      workingDays: [1, 2, 3, 4, 5],
      primaryCentreId: null,
      managerId: null,
    },
  });

  await prisma.teamMembership.create({
    data: {
      userId: academicHead.id,
      orgUnitId: rootOrg.id,
      allocationPercent: 100,
      isPrimary: true,
      roleInTeam: "Academic Head",
    },
  });

  await prisma.orgUnit.update({
    where: { id: rootOrg.id },
    data: { leadId: academicHead.id },
  });

  // Replicate identical structure inside each of the 4 Centres
  for (const centre of CENTRES) {
    const centreUnit = await prisma.orgUnit.create({
      data: {
        code: `CTR-${centre.code}`,
        name: centre.name,
        type: OrgUnitType.CENTRE,
        parentId: rootOrg.id,
        description: centre.description,
      },
    });

    // 1. Centre Director (reports directly to Academic Head)
    const director = await prisma.user.create({
      data: {
        employeeCode: formatEmpCode(),
        email: `director.${centre.slug}@pwioi.edu`,
        name: `Director — ${centre.name}`,
        passwordHash,
        systemRole: SystemRole.DIRECTOR,
        roleDefinitionId: roleDefsByCode["ROLE-DIRECTOR"],
        specialization: "Centre Leadership",
        designation: `Centre Director — ${centre.name}`,
        dailyCapacityHours: 8.0,
        workingDays: [1, 2, 3, 4, 5],
        primaryCentreId: centreUnit.id,
        managerId: academicHead.id,
      },
    });

    await prisma.orgUnit.update({
      where: { id: centreUnit.id },
      data: { leadId: director.id },
    });

    await prisma.teamMembership.create({
      data: {
        userId: director.id,
        orgUnitId: centreUnit.id,
        allocationPercent: 100,
        isPrimary: true,
        roleInTeam: "Centre Director",
      },
    });

    // Verticals under this Centre
    const btechUnit = await prisma.orgUnit.create({
      data: {
        code: `UNIT-${centre.code}-BTECH`,
        name: `B.Tech Academics — ${centre.name}`,
        type: OrgUnitType.VERTICAL,
        parentId: centreUnit.id,
        description: `${centre.name} B.Tech Core Curriculum & 5 Domain Faculties`,
      },
    });

    const coordUnit = await prisma.orgUnit.create({
      data: {
        code: `UNIT-${centre.code}-COORD`,
        name: `Academic Coordination — ${centre.name}`,
        type: OrgUnitType.VERTICAL,
        parentId: centreUnit.id,
        description: `${centre.name} Academic Operations & Scheduling`,
      },
    });

    const facilityUnit = await prisma.orgUnit.create({
      data: {
        code: `UNIT-${centre.code}-FAC`,
        name: `Facilities & Operations — ${centre.name}`,
        type: OrgUnitType.VERTICAL,
        parentId: centreUnit.id,
        description: `${centre.name} Campus Infrastructure & Lab Operations`,
      },
    });

    const pwSkillsUnit = await prisma.orgUnit.create({
      data: {
        code: `UNIT-${centre.code}-PWSKILLS`,
        name: `PW Skills — ${centre.name}`,
        type: OrgUnitType.VERTICAL,
        parentId: centreUnit.id,
        leadId: director.id,
        description: `${centre.name} PW Skills Team (Full Stack Development & Data Analytics)`,
      },
    });

    const sstUnit = await prisma.orgUnit.create({
      data: {
        code: `UNIT-${centre.code}-SST`,
        name: `SST Team — ${centre.name}`,
        type: OrgUnitType.VERTICAL,
        parentId: centreUnit.id,
        leadId: director.id,
        description: `${centre.name} Student Success Team (2 Members)`,
      },
    });

    // 2a. HOD (reports to Centre Director)
    const hod = await prisma.user.create({
      data: {
        employeeCode: formatEmpCode(),
        email: `hod.${centre.slug}@pwioi.edu`,
        name: `HOD — ${centre.name}`,
        passwordHash,
        systemRole: SystemRole.HOD,
        roleDefinitionId: roleDefsByCode["ROLE-HOD"],
        specialization: "B.Tech Academics",
        designation: `HOD — ${centre.name}`,
        dailyCapacityHours: 8.0,
        workingDays: [1, 2, 3, 4, 5],
        primaryCentreId: centreUnit.id,
        managerId: director.id,
      },
    });

    await prisma.orgUnit.update({
      where: { id: btechUnit.id },
      data: { leadId: hod.id },
    });

    await prisma.teamMembership.create({
      data: {
        userId: hod.id,
        orgUnitId: btechUnit.id,
        allocationPercent: 100,
        isPrimary: true,
        roleInTeam: "Head of Department",
      },
    });
    await assignUserSkills(hod.id, [
      ["DSA", 5],
      ["Teaching & Pedagogy", 5],
    ]);

    // 2b. Academic Coordinator (reports to Centre Director)
    const coordinator = await prisma.user.create({
      data: {
        employeeCode: formatEmpCode(),
        email: `coordinator.${centre.slug}@pwioi.edu`,
        name: `Academic Coordinator — ${centre.name}`,
        passwordHash,
        systemRole: SystemRole.ACADEMIC_COORDINATOR,
        roleDefinitionId: roleDefsByCode["ROLE-COORDINATOR"],
        specialization: "Academic Scheduling & Coordination",
        designation: `Academic Coordinator — ${centre.name}`,
        dailyCapacityHours: 8.0,
        workingDays: [1, 2, 3, 4, 5],
        primaryCentreId: centreUnit.id,
        managerId: director.id,
      },
    });

    await prisma.orgUnit.update({
      where: { id: coordUnit.id },
      data: { leadId: coordinator.id },
    });

    await prisma.teamMembership.create({
      data: {
        userId: coordinator.id,
        orgUnitId: coordUnit.id,
        allocationPercent: 100,
        isPrimary: true,
        roleInTeam: "Academic Coordinator",
      },
    });
    await assignUserSkills(coordinator.id, [["Teaching & Pedagogy", 4]]);

    // 2c. Facility Manager (reports to Centre Director)
    const facilityMgr = await prisma.user.create({
      data: {
        employeeCode: formatEmpCode(),
        email: `facility.${centre.slug}@pwioi.edu`,
        name: `Facility Manager — ${centre.name}`,
        passwordHash,
        systemRole: SystemRole.FACILITY_MANAGER,
        roleDefinitionId: roleDefsByCode["ROLE-FACILITY-MGR"],
        specialization: "Campus Facilities & Labs",
        designation: `Facility Manager — ${centre.name}`,
        dailyCapacityHours: 8.0,
        workingDays: [1, 2, 3, 4, 5],
        primaryCentreId: centreUnit.id,
        managerId: director.id,
      },
    });

    await prisma.orgUnit.update({
      where: { id: facilityUnit.id },
      data: { leadId: facilityMgr.id },
    });

    await prisma.teamMembership.create({
      data: {
        userId: facilityMgr.id,
        orgUnitId: facilityUnit.id,
        allocationPercent: 100,
        isPrimary: true,
        roleInTeam: "Facility Manager",
      },
    });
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
      const created = await prisma.user.create({
        data: {
          employeeCode: formatEmpCode(),
          email: `${member.emailPrefix}.${centre.slug}@pwioi.edu`,
          name: member.name,
          passwordHash,
          systemRole: SystemRole.FACULTY,
          roleDefinitionId: roleDefsByCode["ROLE-PWSKILLS-FACULTY"],
          specialization: member.specialization,
          designation: member.name,
          dailyCapacityHours: 8.0,
          workingDays: [1, 2, 3, 4, 5],
          primaryCentreId: centreUnit.id,
          managerId: director.id,
        },
      });
      await prisma.teamMembership.create({
        data: {
          userId: created.id,
          orgUnitId: pwSkillsUnit.id,
          allocationPercent: 100,
          isPrimary: true,
          roleInTeam: "PW Skills Team Member",
        },
      });
      await assignUserSkills(created.id, member.skills);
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
      const created = await prisma.user.create({
        data: {
          employeeCode: formatEmpCode(),
          email: `sst.member${member.idx}.${centre.slug}@pwioi.edu`,
          name: `SST Member ${member.idx} — ${centre.name}`,
          passwordHash,
          systemRole: SystemRole.SST_MEMBER,
          roleDefinitionId: roleDefsByCode["ROLE-SST-MEMBER"],
          specialization: member.specialization,
          designation: `SST Member ${member.idx} — ${centre.name}`,
          dailyCapacityHours: 8.0,
          workingDays: [1, 2, 3, 4, 5],
          primaryCentreId: centreUnit.id,
          managerId: director.id,
        },
      });
      await prisma.teamMembership.create({
        data: {
          userId: created.id,
          orgUnitId: sstUnit.id,
          allocationPercent: 100,
          isPrimary: true,
          roleInTeam: `SST Member ${member.idx}`,
        },
      });
      await assignUserSkills(created.id, [["Student Success & SST", 5]]);
    }

    // 3. 5 Domain Faculties (all 5 reporting directly to Centre HOD)
    for (const fac of BTECH_DOMAIN_FACULTIES) {
      const created = await prisma.user.create({
        data: {
          employeeCode: formatEmpCode(),
          email: `faculty.${fac.slug}.${centre.slug}@pwioi.edu`,
          name: `${fac.title} — ${centre.name}`,
          passwordHash,
          systemRole: SystemRole.FACULTY,
          roleDefinitionId: roleDefsByCode["ROLE-FACULTY"],
          specialization: fac.specialization,
          designation: `${fac.title} — ${centre.name}`,
          dailyCapacityHours: 8.0,
          workingDays: [1, 2, 3, 4, 5],
          primaryCentreId: centreUnit.id,
          managerId: hod.id,
        },
      });
      await prisma.teamMembership.create({
        data: {
          userId: created.id,
          orgUnitId: btechUnit.id,
          allocationPercent: 100,
          isPrimary: true,
          roleInTeam: fac.title,
        },
      });
      await assignUserSkills(created.id, fac.skills);
    }
  }

  console.log("Phase 9 replicated 4-centre clean seed complete:", {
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
