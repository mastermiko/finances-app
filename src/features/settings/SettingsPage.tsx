import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { Link, Navigate, useParams } from '@tanstack/react-router';
import {
  Archive,
  ArrowLeft,
  BookOpen,
  DatabaseBackup,
  FileDown,
  Gauge,
  Goal,
  HardDrive,
  Info,
  Landmark,
  Layers,
  ListFilter,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  SpellCheck,
  Tags,
  type LucideIcon,
} from 'lucide-react';
import { T, useT, type MessageId } from '@/i18n';
import { Skeleton } from '@/ui';
import { PageHeader } from '@/app/Layout';
import { useMediaQuery, WIDE_QUERY } from '../shared/hooks';
import styles from './SettingsPage.module.css';

/** Four groups, so that a dozen entries stay easy to scan. */
const GROUPS = [
  { id: 'display', sections: ['general'] },
  {
    id: 'organise',
    sections: ['categories', 'accounts', 'caps', 'goals', 'tags', 'rules', 'labels'],
  },
  { id: 'data', sections: ['data', 'backups', 'trash', 'storage', 'danger'] },
  { id: 'help', sections: ['help', 'privacy', 'about'] },
] as const;
export type SectionId = (typeof GROUPS)[number]['sections'][number];
export const SECTIONS: readonly SectionId[] = GROUPS.flatMap(
  (g): readonly SectionId[] => g.sections,
);

const META: Record<SectionId, { icon: LucideIcon; title: MessageId }> = {
  general: { icon: SlidersHorizontal, title: 'settings.general' },
  categories: { icon: Layers, title: 'settings.categories' },
  accounts: { icon: Landmark, title: 'settings.accounts' },
  caps: { icon: Gauge, title: 'caps.title' },
  goals: { icon: Goal, title: 'settings.goals' },
  tags: { icon: Tags, title: 'settings.tags' },
  rules: { icon: ListFilter, title: 'settings.rules' },
  labels: { icon: SpellCheck, title: 'settings.labels' },
  data: { icon: FileDown, title: 'settings.data' },
  backups: { icon: DatabaseBackup, title: 'settings.backups' },
  trash: { icon: Archive, title: 'settings.trash' },
  storage: { icon: HardDrive, title: 'settings.storage' },
  danger: { icon: ShieldAlert, title: 'settings.danger' },
  help: { icon: BookOpen, title: 'settings.help' },
  privacy: { icon: ShieldCheck, title: 'settings.privacy' },
  about: { icon: Info, title: 'settings.about' },
};

const lazySection = (loader: () => Promise<{ default: ComponentType }>): ComponentType =>
  lazy(loader);

const COMPONENTS: Record<SectionId, ComponentType> = {
  general: lazySection(() => import('./GeneralSettings')),
  categories: lazySection(() => import('./CategoriesSettings')),
  accounts: lazySection(() => import('./AccountsSettings')),
  tags: lazySection(() => import('./TagsSettings')),
  rules: lazySection(() => import('./RulesSettings')),
  labels: lazySection(() => import('./LabelsSettings')),
  caps: lazySection(() => import('./CapsSettings')),
  goals: lazySection(() => import('./GoalsSettings')),
  data: lazySection(() => import('./DataSettings')),
  backups: lazySection(() => import('./BackupsSettings')),
  trash: lazySection(() => import('./TrashSettings')),
  storage: lazySection(() => import('./StorageSettings')),
  privacy: lazySection(() => import('./PrivacySettings')),
  help: lazySection(() => import('./HelpGuide')),
  about: lazySection(() => import('./AboutSettings')),
  danger: lazySection(() => import('./DangerSettings')),
};

export function isSection(value: string): value is SectionId {
  return (SECTIONS as readonly string[]).includes(value);
}

export function SettingsIndexPage(): ReactNode {
  const wide = useMediaQuery(WIDE_QUERY);
  return wide ? <SettingsLayout section="general" /> : <SettingsLayout section={null} />;
}

export function SettingsSectionPage(): ReactNode {
  const { section } = useParams({ from: '/settings/$section' });
  // Address of version 1: recurrences are now the fixed charges.
  if (section === 'recurrences') return <Navigate to="/charges" replace />;
  return <SettingsLayout section={isSection(section) ? section : 'general'} />;
}

function SettingsLayout({ section }: { section: SectionId | null }): ReactNode {
  const t = useT();
  const wide = useMediaQuery(WIDE_QUERY);
  const showList = wide || section === null;
  const Component = section ? COMPONENTS[section] : null;
  return (
    <div className={wide ? styles.split : undefined}>
      {showList ? (
        <nav aria-label={t('settings.title')} className={styles.nav}>
          {!section || wide ? <PageHeader title={<T id="settings.title" />} /> : null}
          {GROUPS.map((group) => (
            <section key={group.id} className={styles.group}>
              <h2>
                <T id={`settings.group.${group.id}`} />
              </h2>
              <ul className={styles.list} role="list">
                {group.sections.map((id) => {
                  const { icon: Icon, title } = META[id];
                  return (
                    <li key={id}>
                      <Link
                        to="/settings/$section"
                        params={{ section: id }}
                        className={[styles.item, id === 'danger' ? styles.danger : ''].join(' ')}
                        aria-current={id === section ? 'page' : undefined}
                      >
                        <Icon aria-hidden="true" />
                        <span className={styles.itemTitle}>
                          <T id={title} />
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </nav>
      ) : null}
      {section && Component ? (
        <div className={styles.content}>
          {!wide ? (
            <Link to="/settings" className={styles.back}>
              <ArrowLeft aria-hidden="true" />
              <T id="settings.back" />
            </Link>
          ) : null}
          <PageHeader title={<T id={META[section].title} />} />
          <Suspense fallback={<Skeleton height={200} />}>
            <Component />
          </Suspense>
        </div>
      ) : null}
    </div>
  );
}
