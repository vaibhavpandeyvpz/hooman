import { MenuScreen } from "../../configure/components/MenuScreen.js";

export type SelectPickerItem = {
  label: string;
  value: string;
};

type SelectPickerProps = {
  title: string;
  items: SelectPickerItem[];
  onSelect: (value: string) => void;
};

export function SelectPicker({ title, items, onSelect }: SelectPickerProps) {
  return (
    <MenuScreen
      chat
      title={title}
      items={items.map((item) => ({
        label: item.label,
        value: () => onSelect(item.value),
      }))}
    />
  );
}
