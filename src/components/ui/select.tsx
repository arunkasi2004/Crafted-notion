import * as React from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>;

interface ParsedOption {
  type: 'option';
  value: string;
  label: string;
  disabled: boolean;
}

interface ParsedGroup {
  type: 'group';
  label: string;
}

type ParsedItem = ParsedOption | ParsedGroup;

function getNodeText(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(getNodeText).join('');
  if (React.isValidElement(node)) {
    return getNodeText((node.props as { children?: React.ReactNode }).children);
  }
  return '';
}

function parseSelectChildren(children: React.ReactNode): ParsedItem[] {
  const items: ParsedItem[] = [];

  const visit = (node: React.ReactNode) => {
    React.Children.forEach(node, (child) => {
      if (!React.isValidElement(child)) return;

      if (child.type === React.Fragment) {
        visit((child.props as { children?: React.ReactNode }).children);
        return;
      }

      if (child.type === 'optgroup') {
        const props = child.props as React.OptgroupHTMLAttributes<HTMLOptGroupElement>;
        if (props.label) {
          items.push({ type: 'group', label: props.label });
        }
        visit(props.children);
        return;
      }

      if (child.type === 'option') {
        const props = child.props as React.OptionHTMLAttributes<HTMLOptionElement>;
        const label = getNodeText(props.children);
        const value = props.value !== undefined ? String(props.value) : label;
        items.push({
          type: 'option',
          value,
          label,
          disabled: Boolean(props.disabled),
        });
      }
    });
  };

  visit(children);
  return items;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      className,
      children,
      value,
      defaultValue,
      onChange,
      onBlur,
      disabled,
      name,
      id,
      required,
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledBy,
      'aria-describedby': ariaDescribedBy,
      ...rest
    },
    forwardedRef
  ) => {
    const items = React.useMemo(() => parseSelectChildren(children), [children]);
    const options = React.useMemo(
      () => items.filter((item): item is ParsedOption => item.type === 'option'),
      [items]
    );

    const isControlled = value !== undefined;
    const initialUncontrolled = React.useMemo(() => {
      if (defaultValue !== undefined) return String(defaultValue);
      return options[0]?.value ?? '';
    }, [defaultValue, options]);

    const [uncontrolledValue, setUncontrolledValue] = React.useState<string>(initialUncontrolled);
    const currentValue = isControlled ? String(value) : uncontrolledValue;

    const nativeRef = React.useRef<HTMLSelectElement | null>(null);
    const triggerRef = React.useRef<HTMLButtonElement | null>(null);
    const menuRef = React.useRef<HTMLDivElement | null>(null);
    const listboxId = React.useId();

    const [open, setOpen] = React.useState(false);
    const [activeIndex, setActiveIndex] = React.useState<number>(-1);
    const [menuPos, setMenuPos] = React.useState<{
      top: number;
      left: number;
      width: number;
      maxHeight: number;
      placement: 'bottom' | 'top';
    } | null>(null);

    const forwardedRefRef = React.useRef(forwardedRef);
    forwardedRefRef.current = forwardedRef;

    const setMergedRef = React.useCallback((node: HTMLSelectElement | null) => {
      nativeRef.current = node;
      const fRef = forwardedRefRef.current;
      if (typeof fRef === 'function') {
        fRef(node);
      } else if (fRef) {
        fRef.current = node;
      }
    }, []);

    // Sync initial/async native select value (e.g. react-hook-form defaultValues or form reset)
    React.useLayoutEffect(() => {
      const el = nativeRef.current;
      if (!el || isControlled) return;
      if (el.value !== uncontrolledValue && options.some((o) => o.value === el.value)) {
        setUncontrolledValue(el.value);
      }
    }, [isControlled, options, uncontrolledValue]);

    React.useEffect(() => {
      const el = nativeRef.current;
      const form = el?.form;
      if (!el || !form || isControlled) return;
      const handleFormReset = () => {
        requestAnimationFrame(() => {
          if (nativeRef.current) {
            setUncontrolledValue(nativeRef.current.value);
          }
        });
      };
      form.addEventListener('reset', handleFormReset);
      return () => form.removeEventListener('reset', handleFormReset);
    }, [isControlled]);

    const selectedOption = options.find((opt) => opt.value === currentValue);
    const displayLabel =
      selectedOption?.label ?? (currentValue ? currentValue : options[0]?.label ?? 'Select…');
    const isPlaceholder = !selectedOption || selectedOption.value === '';

    const updatePosition = React.useCallback(() => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const viewportH = window.innerHeight;
      const viewportW = window.innerWidth;
      const spaceBelow = viewportH - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const placement: 'bottom' | 'top' =
        spaceBelow < 200 && spaceAbove > spaceBelow ? 'top' : 'bottom';
      const maxHeight = Math.max(140, Math.min(280, placement === 'bottom' ? spaceBelow : spaceAbove));
      const width = Math.max(rect.width, 180);
      const maxLeft = Math.max(8, viewportW - width - 8);
      const left = Math.min(Math.max(8, rect.left), maxLeft);
      const top = placement === 'bottom' ? rect.bottom + 6 : rect.top - 6;

      setMenuPos({ top, left, width, maxHeight, placement });
    }, []);

    React.useLayoutEffect(() => {
      if (!open) return;
      updatePosition();
      const selectedIdx = options.findIndex((o) => o.value === currentValue && !o.disabled);
      const firstEnabledIdx = options.findIndex((o) => !o.disabled);
      setActiveIndex(selectedIdx >= 0 ? selectedIdx : firstEnabledIdx);
    }, [open, updatePosition, options, currentValue]);

    React.useEffect(() => {
      if (!open) return;
      const handleReposition = () => updatePosition();
      const handlePointerDown = (event: MouseEvent | TouchEvent) => {
        const target = event.target as Node | null;
        if (
          triggerRef.current?.contains(target) ||
          menuRef.current?.contains(target)
        ) {
          return;
        }
        setOpen(false);
      };
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus();
        }
      };

      window.addEventListener('resize', handleReposition);
      window.addEventListener('scroll', handleReposition, true);
      document.addEventListener('mousedown', handlePointerDown);
      document.addEventListener('touchstart', handlePointerDown, { passive: true });
      document.addEventListener('keydown', handleKeyDown);
      return () => {
        window.removeEventListener('resize', handleReposition);
        window.removeEventListener('scroll', handleReposition, true);
        document.removeEventListener('mousedown', handlePointerDown);
        document.removeEventListener('touchstart', handlePointerDown);
        document.removeEventListener('keydown', handleKeyDown);
      };
    }, [open, updatePosition]);

    const commitOption = React.useCallback(
      (opt: ParsedOption) => {
        if (opt.disabled || disabled) return;
        const el = nativeRef.current;
        if (el) {
          el.value = opt.value;
        }
        if (!isControlled) {
          setUncontrolledValue(opt.value);
        }
        if (el && onChange) {
          const syntheticEvent = {
            target: el,
            currentTarget: el,
            type: 'change',
            bubbles: true,
          } as unknown as React.ChangeEvent<HTMLSelectElement>;
          onChange(syntheticEvent);
        }
        setOpen(false);
        triggerRef.current?.focus();
      },
      [disabled, isControlled, onChange]
    );

    const moveActive = (delta: 1 | -1) => {
      if (options.length === 0) return;
      let idx = activeIndex;
      for (let step = 0; step < options.length; step++) {
        idx = (idx + delta + options.length) % options.length;
        if (!options[idx].disabled) {
          setActiveIndex(idx);
          const optionEl = menuRef.current?.querySelector<HTMLElement>(
            `[data-option-index="${idx}"]`
          );
          optionEl?.scrollIntoView?.({ block: 'nearest' });
          return;
        }
      }
    };

    const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (disabled) return;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (!open) setOpen(true);
        else moveActive(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (!open) setOpen(true);
        else moveActive(-1);
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (open && activeIndex >= 0 && options[activeIndex]) {
          commitOption(options[activeIndex]);
        } else {
          setOpen((prev) => !prev);
        }
      } else if (event.key === 'Tab' && open) {
        setOpen(false);
      } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const char = event.key.toLowerCase();
        const matchIdx = options.findIndex(
          (o, idx) => !o.disabled && idx !== activeIndex && o.label.toLowerCase().startsWith(char)
        );
        if (matchIdx >= 0) {
          if (open) {
            setActiveIndex(matchIdx);
            const optionEl = menuRef.current?.querySelector<HTMLElement>(
              `[data-option-index="${matchIdx}"]`
            );
            optionEl?.scrollIntoView?.({ block: 'nearest' });
          } else {
            commitOption(options[matchIdx]);
          }
        }
      }
    };

    return (
      <div className={cn('relative inline-flex w-full', className)}>
        {/* Native hidden select keeps react-hook-form refs, FormData, and HTML semantics working */}
        <select
          ref={setMergedRef}
          tabIndex={-1}
          aria-hidden="true"
          name={name}
          required={required}
          disabled={disabled}
          {...(isControlled ? { value: currentValue } : { defaultValue })}
          onChange={() => {}}
          className="sr-only pointer-events-none"
        >
          {children}
        </select>

        <button
          ref={triggerRef}
          type="button"
          id={id}
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-describedby={ariaDescribedBy}
          disabled={disabled}
          onClick={() => setOpen((prev) => !prev)}
          onKeyDown={handleTriggerKeyDown}
          onBlur={(e) => {
            if (!onBlur || !nativeRef.current) return;
            const related = e.relatedTarget as Node | null;
            if (menuRef.current?.contains(related)) return;
            onBlur({
              target: nativeRef.current,
              currentTarget: nativeRef.current,
              type: 'blur',
            } as unknown as React.FocusEvent<HTMLSelectElement>);
          }}
          className={cn(
            'group flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-input bg-card px-3.5 py-2 text-left text-base font-normal text-foreground shadow-[0_1px_2px_rgba(17,17,17,0.03)] transition-[border-color,box-shadow,background-color] duration-150 hover:border-foreground/30 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-50',
            open && 'border-primary ring-2 ring-primary/20',
            className
          )}
          {...(rest as React.ButtonHTMLAttributes<HTMLButtonElement>)}
        >
          <span
            className={cn(
              'min-w-0 flex-1 truncate',
              isPlaceholder && 'text-muted-foreground'
            )}
          >
            {displayLabel}
          </span>
          <ChevronDown
            className={cn(
              'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:text-foreground',
              open && 'rotate-180 text-primary'
            )}
            aria-hidden="true"
          />
        </button>

        {open &&
          menuPos &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={menuRef}
              id={listboxId}
              role="listbox"
              aria-label={ariaLabel ?? 'Options'}
              onClick={(e) => e.stopPropagation()}
              style={{
                position: 'fixed',
                top: menuPos.top,
                left: menuPos.left,
                width: menuPos.width,
                maxHeight: menuPos.maxHeight,
                transform: menuPos.placement === 'top' ? 'translateY(-100%)' : undefined,
              }}
              className="cn-popover-enter z-[120] overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-1.5 text-foreground shadow-[0_14px_34px_-10px_rgba(17,17,17,0.18)]"
            >
              {options.length === 0 ? (
                <div className="px-3 py-2.5 text-sm text-muted-foreground">No options available</div>
              ) : (
                (() => {
                  let optionIdxCounter = -1;
                  return items.map((item, rawIdx) => {
                    if (item.type === 'group') {
                      return (
                        <div
                          key={`group-${rawIdx}-${item.label}`}
                          className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                        >
                          {item.label}
                        </div>
                      );
                    }
                    optionIdxCounter += 1;
                    const optIdx = optionIdxCounter;
                    const isSelected = item.value === currentValue;
                    const isHighlighted = optIdx === activeIndex;

                    return (
                      <button
                        key={`opt-${optIdx}-${item.value}`}
                        type="button"
                        role="option"
                        data-option-index={optIdx}
                        aria-selected={isSelected}
                        disabled={item.disabled}
                        onMouseEnter={() => {
                          if (!item.disabled) setActiveIndex(optIdx);
                        }}
                        onClick={() => commitOption(item)}
                        className={cn(
                          'flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[15px] transition-colors duration-100',
                          isSelected
                            ? 'bg-accent font-semibold text-foreground'
                            : isHighlighted
                              ? 'bg-secondary/80 text-foreground'
                              : 'text-foreground hover:bg-secondary/60',
                          item.disabled && 'cursor-not-allowed opacity-45'
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        {isSelected && (
                          <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                        )}
                      </button>
                    );
                  });
                })()
              )}
            </div>,
            document.body
          )}
      </div>
    );
  }
);
Select.displayName = 'Select';
