import React from 'react';
import type { EventCategory } from '@modules/events/types';
import type { CategoryStatusCode, CategoryStatusInfo } from '@modules/events/domain/brackets';

export const CATEGORY_STATUS_STYLES: Record<
  CategoryStatusCode,
  {
    borderClass: string;
    badgeSelectedClass: string;
    badgeUnselectedClass: string;
  }
> = {
  waiting: {
    borderClass: 'border-orange-500',
    badgeSelectedClass: 'border-orange-400/60 bg-orange-500/20 text-orange-300',
    badgeUnselectedClass: 'border-orange-300 bg-orange-100 text-orange-700',
  },
  in_progress: {
    borderClass: 'border-yellow-400',
    badgeSelectedClass: 'border-yellow-400/60 bg-yellow-400/20 text-yellow-300',
    badgeUnselectedClass: 'border-yellow-400 bg-yellow-100 text-yellow-800',
  },
  finished: {
    borderClass: 'border-emerald-500',
    badgeSelectedClass: 'border-emerald-400/60 bg-emerald-500/20 text-emerald-300',
    badgeUnselectedClass: 'border-emerald-300 bg-emerald-100 text-emerald-700',
  },
};

export interface CategorySelectorCardProps {
  category: EventCategory;
  statusInfo: CategoryStatusInfo;
  isSelected: boolean;
  onClick: () => void;
  showPriority?: boolean;
  inscritosCount?: number;
  categoryLimit?: number;
}

export const CategorySelectorCard: React.FC<CategorySelectorCardProps> = ({
  category,
  statusInfo,
  isSelected,
  onClick,
  showPriority = false,
  inscritosCount,
  categoryLimit,
}) => {
  const statusStyle = CATEGORY_STATUS_STYLES[statusInfo.code];
  const hasOccupancy = inscritosCount !== undefined && categoryLimit !== undefined;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-w-0 min-h-[68px] rounded-xl border-2 px-3 py-2.5 text-xs leading-tight font-black transition-all active:scale-[0.98] cursor-pointer break-words flex flex-col items-center justify-center gap-1 ${
        statusStyle.borderClass
      } ${
        isSelected
          ? 'bg-slate-900 text-white shadow-md'
          : 'bg-white text-slate-600 hover:bg-slate-50'
      }`}
    >
      <span className="leading-tight">{category.name}</span>

      {showPriority ? (
        <span className="leading-tight">
          [{category.priority}]
          {category.abbreviation ? `(${category.abbreviation})` : ''}
        </span>
      ) : (
        category.abbreviation && (
          <span className="leading-tight">({category.abbreviation})</span>
        )
      )}

      {hasOccupancy && (
        <span className={`text-[11px] font-black ${isSelected ? 'text-emerald-300' : 'text-emerald-600'}`}>
          {inscritosCount} / {categoryLimit}
        </span>
      )}

      {category.startTime && (
        <span className={`text-[10px] font-bold ${isSelected ? 'text-emerald-300' : 'text-emerald-600'}`}>
          Início: {category.startTime}
        </span>
      )}

      <span
        className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-black leading-none ${
          isSelected ? statusStyle.badgeSelectedClass : statusStyle.badgeUnselectedClass
        }`}
      >
        {statusInfo.label}
      </span>
    </button>
  );
};
