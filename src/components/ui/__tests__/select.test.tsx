import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Select } from '../select';

describe('Studio Desk Select dropdown', () => {
  it('opens a custom listbox, selects an option, and invokes controlled onChange', () => {
    const onChange = vi.fn();

    function Controlled() {
      const [val, setVal] = useState('Small');
      return (
        <Select
          aria-label="Project size"
          value={val}
          onChange={(e) => {
            setVal(e.target.value);
            onChange(e.target.value);
          }}
        >
          <option value="Small">Small</option>
          <option value="Medium">Medium</option>
          <option value="Large">Large</option>
        </Select>
      );
    }

    render(<Controlled />);

    const trigger = screen.getByRole('combobox', { name: 'Project size' });
    expect(trigger).toHaveTextContent('Small');

    fireEvent.click(trigger);
    const option = screen.getByRole('option', { name: 'Large' });
    fireEvent.click(option);

    expect(onChange).toHaveBeenCalledWith('Large');
    expect(trigger).toHaveTextContent('Large');
  });

  it('supports react-hook-form register() and form submission', async () => {
    const onSubmitted = vi.fn();

    function HookForm() {
      const { register, handleSubmit } = useForm<{ source: string }>({
        defaultValues: { source: 'Website' },
      });

      return (
        <form onSubmit={handleSubmit((data) => onSubmitted(data))}>
          <Select aria-label="Source" {...register('source')}>
            <option value="Website">Website</option>
            <option value="Referral">Referral</option>
            <option value="Instagram">Instagram</option>
          </Select>
          <button type="submit">Submit</button>
        </form>
      );
    }

    render(<HookForm />);

    const trigger = screen.getByRole('combobox', { name: 'Source' });
    expect(trigger).toHaveTextContent('Website');

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('option', { name: 'Referral' }));
    expect(trigger).toHaveTextContent('Referral');

    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => {
      expect(onSubmitted).toHaveBeenCalledWith({ source: 'Referral' });
    });
  });

  it('supports keyboard navigation (ArrowDown + Enter) and Escape close', () => {
    const onChange = vi.fn();

    render(
      <Select aria-label="Unit" defaultValue="sqft" onChange={(e) => onChange(e.target.value)}>
        <option value="sqft">Feet &amp; sq ft</option>
        <option value="sqm">Metric (sq m)</option>
      </Select>
    );

    const trigger = screen.getByRole('combobox', { name: 'Unit' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith('sqm');
    expect(trigger).toHaveTextContent('Metric (sq m)');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
