import type { OrgUnitType } from "@prisma/client";

export interface FlatOrgUnit {
  id: string;
  code: string;
  name: string;
  type: OrgUnitType;
  description: string | null;
  parentId: string | null;
  leadName: string | null;
  memberUserIds: string[];
}

export interface OrgTreeNode {
  id: string;
  code: string;
  name: string;
  type: OrgUnitType;
  description: string | null;
  leadName: string | null;
  directHeadcount: number;
  totalHeadcount: number;
  children: OrgTreeNode[];
}

const TYPE_ORDER: Record<OrgUnitType, number> = {
  ORGANIZATION: 0,
  CENTRE: 1,
  VERTICAL: 2,
  DEPARTMENT: 2,
  SUB_VERTICAL: 3,
  TEAM: 3,
  SUB_TEAM: 4,
};

/**
 * Builds a recursive OrgUnit tree from flat database rows and computes
 * both direct team headcount and deduplicated subtree headcount.
 * Any unit whose parentId is null or not present in `units` becomes a root node,
 * supporting role-scoped subtrees cleanly.
 */
export function buildOrgTree(units: FlatOrgUnit[]): OrgTreeNode[] {
  const unitIds = new Set(units.map((u) => u.id));
  const childrenByParent = new Map<string | null, FlatOrgUnit[]>();

  for (const unit of units) {
    const effectiveParentId =
      unit.parentId && unitIds.has(unit.parentId) ? unit.parentId : null;
    const list = childrenByParent.get(effectiveParentId) ?? [];
    list.push(unit);
    childrenByParent.set(effectiveParentId, list);
  }

  function buildNode(unit: FlatOrgUnit): { node: OrgTreeNode; userSet: Set<string> } {
    const userSet = new Set<string>(unit.memberUserIds);
    const rawChildren = (childrenByParent.get(unit.id) ?? [])
      .slice()
      .sort((a, b) => {
        const orderDiff = TYPE_ORDER[a.type] - TYPE_ORDER[b.type];
        return orderDiff !== 0 ? orderDiff : a.name.localeCompare(b.name);
      });

    const childNodes: OrgTreeNode[] = [];
    for (const child of rawChildren) {
      const built = buildNode(child);
      childNodes.push(built.node);
      for (const uid of built.userSet) {
        userSet.add(uid);
      }
    }

    return {
      node: {
        id: unit.id,
        code: unit.code,
        name: unit.name,
        type: unit.type,
        description: unit.description,
        leadName: unit.leadName,
        directHeadcount: new Set(unit.memberUserIds).size,
        totalHeadcount: userSet.size,
        children: childNodes,
      },
      userSet,
    };
  }

  const roots = (childrenByParent.get(null) ?? [])
    .slice()
    .sort((a, b) => {
      const orderDiff = TYPE_ORDER[a.type] - TYPE_ORDER[b.type];
      return orderDiff !== 0 ? orderDiff : a.name.localeCompare(b.name);
    });
  return roots.map((root) => buildNode(root).node);
}
