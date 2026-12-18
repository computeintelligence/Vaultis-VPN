export type NavItem = {
  id: string;
  path: string;
  label: string;
  subtitle: string;
  icon: string;
};

/** Icon paths and copy are the prototype's own. */
export const NAV: NavItem[] = [
  {
    id: 'home',
    path: '/',
    label: 'Home',
    subtitle: 'Private by design',
    icon: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  },
  {
    id: 'servers',
    path: '/servers',
    label: 'Servers',
    subtitle: 'Smart routing and multi-hop',
    icon: 'M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
  },
  {
    id: 'apps',
    path: '/split-tunnel',
    label: 'Split Tunnel',
    subtitle: 'Choose what uses the VPN',
    icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  },
  {
    id: 'shield',
    path: '/threat-shield',
    label: 'Threat Shield',
    subtitle: 'Zero-day phishing and malware defence',
    icon: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  },
  {
    id: 'audit',
    path: '/leak-audit',
    label: 'Leak Audit',
    subtitle: 'Continuous privacy checks',
    icon: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5',
  },
  {
    id: 'chat',
    path: '/assistant',
    label: 'Assistant',
    subtitle: 'Control your network in plain English',
    icon: 'M4 5h16v11H9l-5 4z',
  },
  {
    id: 'settings',
    path: '/settings',
    label: 'Settings',
    subtitle: 'Protocol, kill switch and obfuscation',
    icon: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  },
  {
    id: 'devices',
    path: '/devices',
    label: 'Devices',
    subtitle: 'WireGuard peers you can import',
    icon: 'M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
  },
  {
    id: 'billing',
    path: '/billing',
    label: 'Billing',
    subtitle: 'Plans and payment',
    icon: 'M3 7h18v10H3zM3 11h18M7 15h4',
  },
  {
    id: 'ops',
    path: '/network-ops',
    label: 'Network Ops',
    subtitle: 'Autonomous fleet agents',
    icon: 'M2 12h5l3-8 4 16 3-8h5',
  },
  {
    id: 'profile',
    path: '/profile',
    label: 'Profile',
    subtitle: 'Your plan',
    icon: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c1-5 5-6 8-6s7 1 8 6',
  },
];

export function navItemFor(path: string): NavItem {
  return NAV.find((item) => item.path === path) ?? NAV[0];
}
