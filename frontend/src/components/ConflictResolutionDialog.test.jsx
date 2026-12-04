import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ConflictResolutionDialog from './ConflictResolutionDialog.jsx';

const conflict = {
  id: 'conflict-123',
  baseRevision: 4,
  serverRevision: 5,
  serverState: {
    workspaceTitle: 'Server title',
    documentContent: 'Server draft',
    currentSection: 'document',
    notes: [],
    tasks: [],
  },
  localState: {
    workspaceTitle: 'Local title',
    documentContent: 'Local draft',
    currentSection: 'notes',
    notes: [],
    tasks: [],
  },
};

describe('conflict resolution choices', () => {
  it('shows both versions and submits explicit per-field choices', () => {
    const onResolve = vi.fn();
    render(
      <ConflictResolutionDialog
        conflict={conflict}
        localState={conflict.localState}
        onResolve={onResolve}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText('Server draft')).toBeInTheDocument();
    expect(screen.getByText('Local draft')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Workspace title version' }), {
      target: { value: 'local' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply field choices' }));

    expect(onResolve).toHaveBeenCalledWith(
      'manual',
      expect.objectContaining({ workspaceTitle: 'local' }),
    );
  });

  it('offers keeping either complete version without treating it as a field merge', () => {
    const onResolve = vi.fn();
    render(
      <ConflictResolutionDialog
        conflict={conflict}
        localState={conflict.localState}
        onResolve={onResolve}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Keep server' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep local' }));

    expect(onResolve).toHaveBeenNthCalledWith(1, 'keep-server');
    expect(onResolve).toHaveBeenNthCalledWith(2, 'keep-local');
  });

  it('displays explicit null local fields instead of falling back to an older value', () => {
    const conflictWithOlderResolution = {
      ...conflict,
      resolutionLocalState: { selectedItem: 'previous selection', openPanel: 'previous panel' },
    };
    render(
      <ConflictResolutionDialog
        conflict={conflictWithOlderResolution}
        localState={{ selectedItem: null, openPanel: null }}
        onResolve={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    for (const field of ['Selected item', 'Details panel']) {
      const fieldValues = within(
        screen.getByRole('heading', { name: field }).closest('.conflict-field'),
      ).getAllByText('null');
      expect(fieldValues).toHaveLength(1);
    }
    expect(screen.queryByText('previous selection')).not.toBeInTheDocument();
    expect(screen.queryByText('previous panel')).not.toBeInTheDocument();
  });
});
