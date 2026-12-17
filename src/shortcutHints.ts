type Commands = Record<string, [string, string]>

// The recorder stores Command as Win, after Shift. Keep keys in combination() order.
const windows:Commands = {
  'Win+A':['быстрые настройки','quick settings'],
  'Win+D':['показать рабочий стол','show desktop'],
  'Win+E':['открыть Проводник','open File Explorer'],
  'Win+G':['открыть игровую панель','open Game Bar'],
  'Win+H':['голосовой ввод','voice typing'],
  'Win+I':['открыть параметры Windows','open Windows Settings'],
  'Win+L':['заблокировать компьютер','lock PC'],
  'Win+M':['свернуть все окна','minimize all windows'],
  'Win+P':['выбрать режим проекции','choose projection mode'],
  'Win+R':['открыть окно «Выполнить»','open Run'],
  'Win+S':['поиск Windows','Windows Search'],
  'Win+V':['история буфера обмена','clipboard history'],
  'Win+X':['меню быстрых ссылок','Quick Link menu'],
  'Win+Tab':['представление задач','Task View'],
  'Win+Space':['сменить раскладку','switch keyboard layout'],
  'Win+Period':['панель эмодзи','emoji panel'],
  'Win+ArrowUp':['развернуть окно','maximize window'],
  'Win+ArrowDown':['восстановить или свернуть окно','restore or minimize window'],
  'Win+ArrowLeft':['закрепить окно слева','snap window left'],
  'Win+ArrowRight':['закрепить окно справа','snap window right'],
  'Shift+Win+S':['снимок области экрана','capture part of the screen'],
  'Alt+F4':['закрыть окно','close window'],
  'Alt+Tab':['переключить окно','switch windows'],
  'Alt+Space':['меню окна','window menu'],
  'Alt+ArrowLeft':['назад','go back'],
  'Alt+ArrowRight':['вперёд','go forward'],
  'Ctrl+Alt+Delete':['экран безопасности Windows','Windows security screen'],
  'Ctrl+Insert':['копировать','copy'],
  'Ctrl+Backspace':['удалить предыдущее слово','delete previous word'],
  F1:['справка','help'], F2:['переименовать','rename'], F3:['поиск','find'],
  F5:['обновить','refresh'], F11:['полный экран','full screen'], F12:['инструменты разработчика','developer tools']
}
const apple:Commands = {
  'Win+Space':['поиск Spotlight','Spotlight search'],
  'Win+Tab':['переключить приложение','switch apps'],
  'Win+Comma':['настройки приложения','app settings'],
  'Win+H':['скрыть приложение','hide app'],
  'Win+M':['свернуть окно','minimize window'],
  'Win+Q':['завершить приложение','quit app'],
  'Shift+Win+3':['снимок экрана','capture screen'],
  'Shift+Win+4':['снимок области экрана','capture part of the screen'],
  'Shift+Win+5':['панель снимков экрана','screenshot toolbar'],
  'Ctrl+Win+Q':['заблокировать экран','lock screen'],
  'Ctrl+Space':['сменить источник ввода','switch input source']
}
const app:Commands = {
  A:['выделить всё','select all'], C:['копировать','copy'], X:['вырезать','cut'],
  V:['вставить','paste'], Z:['отменить действие','undo'], Y:['повторить действие','redo'],
  D:['добавить закладку','bookmark page'], F:['поиск','find'], G:['найти далее','find next'],
  H:['история браузера','browser history'], K:['вставить ссылку','insert link'],
  L:['перейти в адресную строку','focus address bar'], N:['новое окно','new window'],
  O:['открыть файл','open file'], P:['печать','print'], R:['обновить страницу','reload page'],
  S:['сохранить','save'], T:['новая вкладка','new tab'], U:['подчеркнуть','underline'],
  W:['закрыть вкладку','close tab'], Tab:['следующая вкладка','next tab'],
  'Shift+Tab':['предыдущая вкладка','previous tab'],
  'Shift+N':['приватное окно браузера','new private window'],
  'Shift+R':['обновить страницу без кэша','reload without cache'],
  'Shift+S':['сохранить как','save as'], 'Shift+T':['вернуть закрытую вкладку','reopen closed tab'],
  'Shift+V':['вставить без форматирования','paste as plain text'],
  'Shift+Z':['повторить действие','redo']
}

export function shortcutHint(key:string, mac:boolean, en:boolean, conflict:boolean) {
  const t=(ru:string,english:string)=>en?english:ru
  const stash = key==='Ctrl+K' ? t('поиск','search') :
    key==='Ctrl+N' ? t('добавить материал','add an item') :
    key==='Ctrl+Enter' ? t('сохранить новый материал','save a new item') :
    key==='Ctrl+S' || key==='Win+S' && mac ? t('сохранить изменения','save edits') : ''
  const suffix=mac ? key.replace(/(^|\+)Win\+/, '$1') : key.replace(/^Ctrl\+/, '')
  const command=(mac?apple:windows)[key] ?? (suffix!==key ? app[suffix] : undefined)
  const usage=stash ? t(`В Folder — ${stash}.`,`In Folder — ${stash}.`) :
    command ? t(`Обычно — ${command[0]}.`,`Usually — ${command[1]}.`) : ''
  // The registration API reports failure without identifying the owner.
  if(conflict) return t('Глобальный вызов недоступен.','Global shortcut unavailable.')+' '+
    (usage || t('Система не указала, какая команда использует сочетание.','The system did not identify the command using it.'))+
    t(' Выбор сохранён. В Folder сочетание сработает, если система передаст нажатие.',' Saved. It works in Folder if the system passes the keys through.')
  return usage ? usage+t(' Quick может перехватить эту команду.',' Quick may override this command.') : ''
}
