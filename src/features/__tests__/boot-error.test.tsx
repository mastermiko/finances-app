import 'fake-indexeddb/auto';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BootError } from '@/app/BootError';
import { getDb } from '@/data';
import { SCHEMA_VERSION } from '@/domain/model';
import { freshDatabase, renderApp, resetEnvironment } from '@/test/render-app';

const rescueExport = vi.hoisted(() => vi.fn());
vi.mock('@/data/rescue', () => ({ rescueExport }));

beforeEach(async () => {
  await freshDatabase();
  rescueExport.mockReset();
});
afterEach(resetEnvironment);

describe('start-up failure', () => {
  it('lets the user download first, then continue without the local backup', async () => {
    const user = userEvent.setup();
    const onContinue = vi.fn();
    rescueExport.mockResolvedValue({ text: '{}', fileName: 'secours.json', operationCount: 1 });
    render(<BootError code="backupFailed" onContinue={onContinue} />);
    const next = screen.getByRole('button', { name: /Continuer la mise à jour/ });
    expect(next).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Télécharger mes données/ }));
    expect(await screen.findByText(/Fichier enregistré/)).toBeInTheDocument();
    await user.click(next);
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it('says so when the data cannot be read', async () => {
    const user = userEvent.setup();
    rescueExport.mockRejectedValue(new Error('blocked'));
    render(<BootError code="migrationFailed" />);
    await user.click(screen.getByRole('button', { name: /Télécharger mes données/ }));
    expect(await screen.findByText(/La lecture a échoué/)).toBeInTheDocument();
  });

  it('stops a tab left open in the previous version', async () => {
    await renderApp('/');
    const meta = await getDb().meta.get('meta');
    await act(async () => {
      await getDb().meta.put({ ...meta!, schemaVersion: SCHEMA_VERSION + 1 });
    });
    expect(await screen.findByText(/version plus récente/)).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});
