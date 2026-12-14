import { describe, expect, it } from 'vitest';
import { workspaceNavigation, type WorkspaceRole } from '@/lib/meridian-data';

function groupedPages(role: WorkspaceRole) {
  return workspaceNavigation[role].reduce<Record<string, string[]>>((groups, item) => {
    const group = item.group ?? 'UNGROUPED';
    groups[group] = [...(groups[group] ?? []), item.page];
    return groups;
  }, {});
}

describe('workspace navigation groups', () => {
  it('groups the Admin pages under the requested headings without introducing routes', () => {
    expect(groupedPages('admin')).toEqual({
      OVERVIEW: ['overview', 'reports'],
      WORKFORCE: ['employees', 'locations', 'shifts'],
      ATTENDANCE: ['attendance', 'face', 'fingerprint', 'devices', 'overtime'],
      'HR OPERATIONS': ['leave', 'payroll', 'notifications'],
      SYSTEM: ['permissions', 'security', 'settings'],
    });
    expect(workspaceNavigation.admin.find((item) => item.page === 'fingerprint')?.label).toContain('Demo/simulation');
    expect(workspaceNavigation.admin.every((item) => item.label.trim() === item.label)).toBe(true);
  });

  it('groups only HR-available pages under the same headings', () => {
    expect(groupedPages('hr')).toEqual({
      OVERVIEW: ['overview', 'reports'],
      WORKFORCE: ['employees', 'locations', 'shifts'],
      ATTENDANCE: ['attendance', 'face', 'fingerprint', 'devices', 'overtime'],
      'HR OPERATIONS': ['leave', 'payroll', 'notifications'],
      SYSTEM: ['security', 'profile'],
    });
    expect(workspaceNavigation.hr.find((item) => item.page === 'fingerprint')?.label).toContain('Demo/simulation');
    expect(workspaceNavigation.hr.some((item) => item.page === 'permissions' || item.page === 'settings')).toBe(false);
  });
});
