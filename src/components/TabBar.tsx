import { Icon, type IconName } from './Icon';

export type Tab = 'home' | 'accessories' | 'activity' | 'plugins' | 'logs';

const items: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'accessories', label: 'Accessories', icon: 'grid' },
  { id: 'activity', label: 'Activity', icon: 'clock' },
  { id: 'plugins', label: 'Plugins', icon: 'box' },
  { id: 'logs', label: 'Logs', icon: 'list' }
];

export function TabBar({ active }: { active: Tab }) {
  return (
    <nav class="tabbar" aria-label="Main">
      {items.map((t) => (
        <a key={t.id} href={`#/${t.id}`} class={t.id === active ? 'tab active' : 'tab'} aria-current={t.id === active ? 'page' : undefined}>
          <Icon name={t.icon} size={24} />
          {t.label}
        </a>
      ))}
    </nav>
  );
}
