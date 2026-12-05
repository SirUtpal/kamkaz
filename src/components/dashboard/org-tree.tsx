"use client";

import React, { useState } from "react";
import type { OrgUnitType } from "@prisma/client";
import {
  Building2,
  ChevronDown,
  ChevronRight,
  FolderTree,
  Layers,
  MapPin,
  Users,
} from "lucide-react";
import type { OrgTreeNode } from "@/lib/org-tree";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const TYPE_STYLES: Record<
  OrgUnitType,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  ORGANIZATION: {
    label: "Organization",
    badgeClass: "bg-teal-50 text-[#115E59] border-teal-200",
    icon: Building2,
  },
  CENTRE: {
    label: "Centre",
    badgeClass: "bg-sky-100 text-sky-800 border-sky-200",
    icon: MapPin,
  },
  VERTICAL: {
    label: "Vertical",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    icon: Layers,
  },
  SUB_VERTICAL: {
    label: "Sub-Vertical",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
    icon: FolderTree,
  },
  DEPARTMENT: {
    label: "Department",
    badgeClass: "bg-slate-100 text-slate-800 border-slate-200",
    icon: Layers,
  },
  TEAM: {
    label: "Team",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    icon: Users,
  },
  SUB_TEAM: {
    label: "Sub-Team",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
    icon: FolderTree,
  },
};

function collectIds(nodes: OrgTreeNode[], maxDepth?: number, depth = 0): string[] {
  const ids: string[] = [];
  for (const node of nodes) {
    if (node.children.length > 0 && (maxDepth === undefined || depth < maxDepth)) {
      ids.push(node.id);
      ids.push(...collectIds(node.children, maxDepth, depth + 1));
    }
  }
  return ids;
}

function OrgTreeBranch({
  node,
  depth,
  expanded,
  onToggle,
}: {
  node: OrgTreeNode;
  depth: number;
  expanded: Set<string>;
  onToggle: (id: string) => void;
}) {
  const hasChildren = node.children.length > 0;
  const isExpanded = expanded.has(node.id);
  const style = TYPE_STYLES[node.type];
  const Icon = style.icon;

  return (
    <div className="select-none">
      <div
        className="group flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 hover:bg-slate-50 transition-colors"
        style={{ paddingLeft: `${depth * 20 + 10}px` }}
      >
        <div className="flex items-center gap-2 min-w-0">
          {hasChildren ? (
            <button
              type="button"
              onClick={() => onToggle(node.id)}
              aria-label={isExpanded ? `Collapse ${node.name}` : `Expand ${node.name}`}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 transition-colors"
            >
              {isExpanded ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>
          ) : (
            <span className="h-6 w-6 shrink-0 flex items-center justify-center text-slate-300">
              •
            </span>
          )}

          <Icon className="h-4 w-4 shrink-0 text-slate-500" />

          <span className="font-medium text-sm text-slate-900 truncate">
            {node.name}
          </span>

          <span className="hidden sm:inline-block font-mono text-[11px] text-slate-400">
            {node.code}
          </span>

          <Badge
            variant="outline"
            className={`text-[10px] font-medium px-1.5 py-0 h-5 ${style.badgeClass}`}
          >
            {style.label}
          </Badge>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {node.leadName && (
            <span className="hidden lg:inline-block text-xs text-slate-500">
              Lead: <span className="font-medium text-slate-700">{node.leadName}</span>
            </span>
          )}

          {node.type === "TEAM" ||
          node.type === "SUB_TEAM" ||
          node.type === "VERTICAL" ||
          node.type === "SUB_VERTICAL" ? (
            <Badge
              variant="secondary"
              className="bg-[#F0FDFA] text-[#0F766E] border border-teal-100 font-medium text-xs"
            >
              {node.directHeadcount} member{node.directHeadcount === 1 ? "" : "s"}
              {node.totalHeadcount > node.directHeadcount
                ? ` (${node.totalHeadcount} total)`
                : ""}
            </Badge>
          ) : (
            <Badge
              variant="secondary"
              className="bg-slate-100 text-slate-700 font-medium text-xs"
            >
              {node.totalHeadcount} unique
            </Badge>
          )}
        </div>
      </div>

      {hasChildren && isExpanded && (
        <div className="border-l border-slate-200/80 ml-5">
          {node.children.map((child) => (
            <OrgTreeBranch
              key={child.id}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              onToggle={onToggle}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function OrgTree({ roots }: { roots: OrgTreeNode[] }) {
  // Expand Organization + Centres + Departments by default so teams are visible immediately
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(collectIds(roots, 3))
  );

  const toggleNode = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const expandAll = () => setExpanded(new Set(collectIds(roots)));
  const collapseAll = () => setExpanded(new Set(collectIds(roots, 1)));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <p className="text-xs text-slate-500">
          Recursive 5-level hierarchy: Organization → Centre → Department → Team → Sub-Team
        </p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={expandAll} className="h-7 text-xs">
            Expand All
          </Button>
          <Button variant="outline" size="sm" onClick={collapseAll} className="h-7 text-xs">
            Collapse to Centres
          </Button>
        </div>
      </div>

      <div className="space-y-0.5">
        {roots.map((root) => (
          <OrgTreeBranch
            key={root.id}
            node={root}
            depth={0}
            expanded={expanded}
            onToggle={toggleNode}
          />
        ))}
      </div>
    </div>
  );
}
