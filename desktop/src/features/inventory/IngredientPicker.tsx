import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, FocusEvent, KeyboardEvent, MouseEvent } from 'react';
import Icon from '../../shared/ui/Icon';
import { normalizeIngredientName } from '../../../../server/src/inventory/formularyIdentity.js';

interface IngredientPickerProps {
  id: string;
  value: string;
  ingredients: string[];
  onSelect: (ingredient: string) => void;
  disabled: boolean;
  placeholder: string;
  inputStyle: CSSProperties;
}

export default function IngredientPicker({
  id, value, ingredients, onSelect, disabled, placeholder, inputStyle,
}: IngredientPickerProps) {
  const listId = useId();
  const popupRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [activeIngredient, setActiveIngredient] = useState('');
  const expanded = open && !disabled;
  const searchTerm = normalizeIngredientName(query ?? '').toLowerCase();
  const matches = useMemo(() => {
    if (!expanded) return [];
    if (!searchTerm) return ingredients;
    return ingredients.filter(ingredient => normalizeIngredientName(ingredient).toLowerCase().includes(searchTerm));
  }, [expanded, ingredients, searchTerm]);
  const activeIndex = matches.indexOf(activeIngredient);
  const activeId = activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined;

  useLayoutEffect(() => {
    const popup = popupRef.current;
    if (!expanded || !popup) return;
    popup.showPopover();
    return () => {
      if (popup.matches(':popover-open')) popup.hidePopover();
    };
  }, [expanded]);

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  const close = () => {
    setOpen(false);
    setQuery(null);
    setActiveIngredient('');
  };

  const select = (ingredient: string) => {
    onSelect(ingredient);
    close();
  };

  const openPicker = (event: FocusEvent<HTMLInputElement> | MouseEvent<HTMLInputElement>) => {
    setOpen(true);
    if (query === null && value) event.currentTarget.select();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      const options = expanded ? matches : ingredients;
      const nextIndex = event.key === 'ArrowDown'
        ? Math.min(activeIndex + 1, options.length - 1)
        : activeIndex < 0 ? options.length - 1 : Math.max(activeIndex - 1, 0);
      setActiveIngredient(options[nextIndex] ?? '');
    } else if (event.key === 'Enter' && expanded) {
      event.preventDefault();
      const ingredient = matches[activeIndex] ?? (matches.length === 1 ? matches[0] : '');
      if (ingredient) select(ingredient);
    } else if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  return (
    <div className="inventory-ingredient-picker">
      <input
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={activeId}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={query ?? value}
        disabled={disabled}
        required
        style={{ ...inputStyle, paddingInlineEnd: 32 }}
        onFocus={openPicker}
        onClick={openPicker}
        onBlur={close}
        onChange={event => {
          if (value) onSelect('');
          setQuery(event.target.value);
          setActiveIngredient('');
          setOpen(true);
        }}
        onKeyDown={handleKeyDown}
      />
      <Icon className="inventory-ingredient-chevron" name="expand_more" size={18} />
      <div popover="manual" ref={popupRef} className="inventory-ingredient-popup">
        <div id={listId} role="listbox" aria-label="Matching ingredients">
          {matches.map((ingredient, index) => (
            <div
              key={ingredient}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={ingredient === value}
              data-active={index === activeIndex || undefined}
              className="inventory-ingredient-option"
              onMouseDown={event => event.preventDefault()}
              onClick={() => select(ingredient)}
            >
              {ingredient}
            </div>
          ))}
        </div>
        {expanded && matches.length === 0 && <p role="status" className="inventory-ingredient-empty">No matching ingredients.</p>}
      </div>
    </div>
  );
}
