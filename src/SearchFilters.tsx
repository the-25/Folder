import { useEffect, useId, useRef, useState } from 'react'
import { SlidersHorizontal, X } from 'lucide-react'
import type { Item } from './library'
import { filters, fileType, fileExtension } from './sidebarPresets'
import { Choice } from './Choice'
import './search-filters.css'

const itemKinds = ['link', 'note', 'image', 'code', 'color', 'file'] as const
const initial = { period: '', kind: '', fileType: '', extension: '', favorite: '', collection: '' }

export function useSearchFilters(items: Item[], en: boolean, collections: string[] = []) {
  const [values, setValues] = useState(initial)
  const [open, setOpen] = useState(false)
  const wrapper = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()
  const active = Object.values(values).some(Boolean)
  const t = (ru: string, english: string) => en ? english : ru
  const title = t('Фильтры поиска', 'Search filters')
  const reset = () => setValues(initial)
  const focusFirst = () => panel.current?.querySelector<HTMLButtonElement>('.choice-trigger')?.focus()
  const close = () => {
    setOpen(false)
    trigger.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    focusFirst()
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  const comparison = new Intl.Collator(en ? 'en' : 'ru', { numeric: true }).compare
  const extensions = new Set(values.extension ? [values.extension] : [])
  const folders = new Set(collections)
  if (values.collection.startsWith('folder:')) folders.add(values.collection.slice(7))
  for (const item of items) {
    if (item.file) {
      const extension = fileExtension(item)
      if (extension) extensions.add(extension)
    }
    if (item.collection) folders.add(item.collection)
  }

  const since = new Date()
  if (values.period === 'today') since.setHours(0, 0, 0, 0)
  else since.setDate(since.getDate() - Number(values.period))

  function matches(item: Item) {
    if (values.period && item.saved < since.getTime()) return false
    if (values.kind && item.kind !== values.kind) return false
    if (values.fileType && (!item.file || fileType(item) !== values.fileType)) return false
    if (values.extension && (!item.file || fileExtension(item) !== values.extension)) return false
    if (values.favorite && Boolean(item.favorite) !== (values.favorite === 'yes')) return false
    const collection = item.collection ? 'folder:' + item.collection : 'none'
    return !values.collection || collection === values.collection
  }

  function selector(key: keyof typeof initial, label: string, any: string, options: [string, string][]) {
    return <div className="search-filter-field">
      <span>{label}</span>
      <Choice value={values[key]} label={label} options={[[ '', any ], ...options]} disabled={!options.length}
        onChange={value => setValues(previous => ({ ...previous, [key]: value }))} />
    </div>
  }

  const controls = <div className="search-filters" ref={wrapper} onBlur={event => {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }} onKeyDown={event => {
    if (open && event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  }}>
    <button type="button" className="search-filters-trigger" ref={trigger} aria-expanded={open}
      data-active={active} aria-controls={open ? id : undefined} aria-haspopup="dialog"
      aria-label={title} aria-description={active ? t('Фильтры применены', 'Filters applied') : undefined}
      title={title} onClick={() => setOpen(!open)}>
      <SlidersHorizontal size={17} aria-hidden="true" />
    </button>
    {open && <div className="search-filters-panel" role="dialog" id={id} aria-labelledby={id + '-title'} ref={panel}>
      <div className="search-filters-header">
        <h2 id={id + '-title'}>{title}</h2>
        <button type="button" aria-label={t('Закрыть фильтры', 'Close filters')} onClick={close}>
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      {selector('period', t('Дата добавления', 'Date added'), t('За всё время', 'Any time'), [
        ['today', t('Сегодня', 'Today')], ['7', t('Последние 7 дней', 'Last 7 days')],
        ['30', t('Последние 30 дней', 'Last 30 days')], ['365', t('Последние 365 дней', 'Last 365 days')],
      ])}
      {selector('kind', t('Тип материала', 'Item type'), t('Все типы', 'All types'),
        itemKinds.map(kind => [kind, filters[kind][en ? 2 : 1]]))}
      {selector('fileType', t('Категория файла', 'File category'), t('Любая категория', 'Any category'), [
        ['image', t('Изображения', 'Images')], ['video', t('Видео', 'Video')], ['audio', t('Аудио', 'Audio')],
        ['pdf', 'PDF'], ['archive', t('Архивы', 'Archives')], ['other', t('Другие файлы', 'Other files')],
      ])}
      {selector('extension', t('Расширение', 'Extension'),
        extensions.size ? t('Любое расширение', 'Any extension') : t('Нет расширений', 'No extensions'),
        [...extensions].sort(comparison).map(extension => [extension, '.' + extension]))}
      {selector('favorite', t('Понравилось', 'Liked'), t('Все материалы', 'All items'), [
        ['yes', t('Только понравившиеся', 'Liked only')], ['no', t('Без лайков', 'Not liked')],
      ])}
      {selector('collection', t('Коллекция', 'Collection'), t('Любая коллекция', 'Any collection'), [
        ['none', t('Без коллекции', 'No collection')],
        ...[...folders].sort(comparison).map((name): [string, string] => ['folder:' + name, name]),
      ])}
      <div className="search-filters-footer">
        <button type="button" disabled={!active} onClick={() => {
          reset()
          focusFirst()
        }}>{t('Сбросить фильтры', 'Reset filters')}</button>
      </div>
    </div>}
  </div>

  return { controls, matches, reset, active }
}

