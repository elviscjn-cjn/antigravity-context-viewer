'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const {
  getStateDir,
  getRawFs,
  isIsolatedTestPath,
  resolveAsarTarget,
  computeAsarTargetKey,
  normalizeTargetPathForCompare
} = require('./asar-engine');
const {
  PROJECT_VERSION,
  loadModulesConfig,
  saveModulesConfig,
  acquireFileLock
} = require('./modules-config');
const {
  safeWriteJsonSync,
  renameFileWithTransientRetrySync,
  unlinkTempWithDeferredRetry
} = require('./meter-storage');

const DEFAULT_SOURCE_ROOT = (!fs.existsSync(path.join(__dirname, 'cli.js')) && fs.existsSync(path.join(__dirname, '..', 'cli.js')))
  ? path.resolve(__dirname, '..')
  : __dirname;

function requireCliModule() {
  return fs.existsSync(path.join(__dirname, 'cli.js')) ? require('./cli') : require('../cli');
}

function hasLiveHostAsset(dir) {
  if (!dir) return false;
  return fs.existsSync(path.join(dir, 'live-host.js')) || fs.existsSync(path.join(dir, 'lib', 'live-host.js'));
}
const {
  sha256File,
  cleanupStaleRecoveryTempFiles,
  inspectHostRecoveryState,
  readLiveRuntimeVersion,
  probeFileWritableUnlocked,
  isFileLockError,
  recoverHostInstallation
} = require('./host-recovery');
const { compareVersions } = require('./meter-core');
const {
  isElectronExecutable,
  isVolatileOrThirdPartyCacheNodePath,
  isUsableNodeBinary,
  findStandaloneNodePath,
  resolveNodePath,
  getAutostartStatus,
  enableAutostart,
  disableAutostart
} = require('./autostart');

const MAX_GUARD_LOG_BYTES = 512 * 1024;
const DEFAULT_GUARD_LOCK_EMPTY_GRACE_MS = 1500;
const DEFAULT_GUARD_INDEX_LOCK_TIMEOUT_MS = 5000;
const DEFAULT_GUARD_SPAWN_LOCK_TIMEOUT_MS = 4000;
const WINDOWS_SILENT_LAUNCHER_NAME = 'host-guard-launcher.vbs';
const WINDOWS_TOAST_AUMID = 'AntigravityContextViewer';
const WINDOWS_TOAST_DISPLAY_NAME = 'Antigravity Context Viewer';
const WINDOWS_TOAST_REG_KEY = `HKCU\\Software\\Classes\\AppUserModelId\\${WINDOWS_TOAST_AUMID}`;
const OFFICIAL_PLUGIN_NAME = 'context-viewer';
const LEGACY_OFFICIAL_PLUGIN_NAME = 'context-meter';
let _officialPluginStateCache = { path: null, sig: null, value: null };

const SUPPORTED_NOTIFICATION_LANGS = Object.freeze([
  'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'it',
  'ru', 'uk', 'ar', 'hi', 'id', 'vi', 'th', 'tr', 'nl', 'pl', 'nb-NO',
  'es-419', 'bn', 'cs', 'fi', 'fil', 'kk', 'ms', 'ro', 'si', 'sv', 'uz'
]);

const LATAM_SPANISH_REGIONS = new Set([
  '419', 'ar', 'bo', 'cl', 'co', 'cr', 'cu', 'do', 'ec', 'gt',
  'hn', 'mx', 'ni', 'pa', 'pe', 'pr', 'py', 'sv', 'uy', 've', 'us'
]);

const GUARD_NOTIFICATION_LOCALES = Object.freeze({
  'zh-CN': {
    restart_required: {
      title: '插件已准备好自动恢复',
      body: '检测到 Antigravity {version} 已更新. 退出并重新打开客户端即可自动生效, 无需重新下载或手动安装.'
    },
    ready_restart_required: {
      title: '插件已自动恢复就绪',
      body: 'Antigravity {version} 更新后的插件已恢复完成, 重启客户端后生效, 无需重新下载或手动安装.'
    },
    recovered: {
      title: 'Antigravity 插件已自动恢复',
      body: '已为 Antigravity {version} 自动恢复 Context Viewer, 重新打开或重启客户端即可生效.'
    },
    incompatible: {
      title: 'Antigravity 新版本暂未适配',
      body: '检测到 Antigravity {version} 与当前插件不兼容, 已保留原版客户端正常使用, 请等待插件更新.'
    },
    locked_retry: {
      title: '等待客户端关闭以完成插件恢复',
      body: 'Antigravity {version} 文件正在被占用, 原文件未受损. 请关闭客户端稍等几秒待恢复完成后再打开.'
    },
    relaunch_stopped: {
      title: '自动带调试端口重启已暂停',
      body: '连续两次尝试为 Antigravity 重启并开启调试端口均未成功, 已停止自动接管. 请手动以调试端口打开客户端, 或重启守护进程后恢复.'
    }
  },
  'zh-TW': {
    restart_required: {
      title: '外掛已準備好自動恢復',
      body: '偵測到 Antigravity {version} 已更新。結束並重新開啟用戶端即可自動生效，無需重新下載或手動安裝。'
    },
    ready_restart_required: {
      title: '外掛已自動恢復就緒',
      body: 'Antigravity {version} 更新後的外掛已恢復完成，重新啟動用戶端即可生效，無需重新下載或手動安裝。'
    },
    recovered: {
      title: 'Antigravity 外掛已自動恢復',
      body: '已為 Antigravity {version} 自動恢復 Context Viewer，重新開啟或重啟用戶端即可生效。'
    },
    incompatible: {
      title: 'Antigravity 新版本尚未相容',
      body: '偵測到 Antigravity {version} 與目前外掛不相容，已保留原版用戶端正常使用，請等待外掛更新。'
    },
    locked_retry: {
      title: '等待用戶端關閉以完成外掛恢復',
      body: 'Antigravity {version} 檔案正被佔用，原檔案未受損。請關閉用戶端稍候數秒待恢復完成後再開啟。'
    },
    relaunch_stopped: {
      title: '自動帶除錯連接埠重啟已暫停',
      body: '連續兩次嘗試為 Antigravity 重新啟動並開啟除錯連接埠皆未成功，已停止自動接管。請手動以除錯連接埠開啟用戶端，或重啟守護程序後恢復。'
    }
  },
  en: {
    restart_required: {
      title: 'Plugin ready for automatic recovery',
      body: 'Antigravity {version} was updated. Quit and reopen Antigravity to restore Context Viewer automatically.'
    },
    ready_restart_required: {
      title: 'Plugin automatically recovered',
      body: 'Context Viewer has been restored for Antigravity {version}. Restart Antigravity to load it.'
    },
    recovered: {
      title: 'Context Viewer restored automatically',
      body: 'Context Viewer was restored for Antigravity {version}. Reopen or restart Antigravity to apply.'
    },
    incompatible: {
      title: 'New Antigravity version not yet supported',
      body: 'Antigravity {version} is not compatible with this plugin yet. The original client was left untouched; please wait for a plugin update.'
    },
    locked_retry: {
      title: 'Waiting for Antigravity to close',
      body: 'Antigravity {version} files are busy and untouched. Close Antigravity and wait a few seconds for recovery to finish before reopening.'
    },
    relaunch_stopped: {
      title: 'Automatic debug-port relaunch paused',
      body: 'Two consecutive attempts to relaunch Antigravity with a debug port failed, so automatic takeover has stopped. Open Antigravity with a debug port manually or restart the watch daemon to resume.'
    }
  },
  ja: {
    restart_required: {
      title: 'プラグイン自動復元の準備完了',
      body: 'Antigravity {version} の更新を検出しました。クライアントを終了して再起動すると自動的に有効になります。'
    },
    ready_restart_required: {
      title: 'プラグインの自動復元が完了しました',
      body: 'Antigravity {version} 向けに Context Viewer を復元しました。クライアントを再起動すると反映されます。'
    },
    recovered: {
      title: 'Context Viewer を自動復元しました',
      body: 'Antigravity {version} 向けに Context Viewer を復元しました。クライアントを再起動してご利用ください。'
    },
    incompatible: {
      title: '新しい Antigravity バージョンは未対応です',
      body: 'Antigravity {version} は現在のプラグインと互換性がありません。元のクライアントはそのまま保持されています。プラグインの更新をお待ちください。'
    },
    locked_retry: {
      title: '復元の完了を待機しています',
      body: 'Antigravity {version} のファイルが使用中です。元のファイルは破損していません。クライアントを閉じて数秒待ってから再度開いてください。'
    },
    relaunch_stopped: {
      title: 'デバッグポート付き自動再起動を停止しました',
      body: 'Antigravity のデバッグポート付き再起動が2回連続で失敗したため、自動引き継ぎを停止しました。手動でデバッグポート付き起動を行うか、監視プロセスを再起動すると再開します。'
    }
  },
  ko: {
    restart_required: {
      title: '플러그인 자동 복구 준비 완료',
      body: 'Antigravity {version} 업데이트가 감지되었습니다. 클라이언트를 종료한 후 다시 열면 자동으로 적용됩니다.'
    },
    ready_restart_required: {
      title: '플러그인 자동 복구 완료',
      body: 'Antigravity {version}용 Context Viewer 복구가 완료되었습니다. 클라이언트를 다시 시작하면 적용됩니다.'
    },
    recovered: {
      title: 'Context Viewer 자동 복구 완료',
      body: 'Antigravity {version}용 Context Viewer가 복구되었습니다. 클라이언트를 다시 열거나 재시작하면 적용됩니다.'
    },
    incompatible: {
      title: '새 Antigravity 버전 미지원',
      body: 'Antigravity {version}은(는) 현재 플러그인과 호환되지 않습니다. 원본 클라이언트는 유지되었으니 플러그인 업데이트를 기다려 주세요.'
    },
    locked_retry: {
      title: '클라이언트 종료 대기 중',
      body: 'Antigravity {version} 파일이 사용 중이며 원본은 손상되지 않았습니다. 클라이언트를 닫고 몇 초 후 다시 열어 주세요.'
    },
    relaunch_stopped: {
      title: '디버그 포트 자동 재시작이 일시 중지됨',
      body: 'Antigravity를 디버그 포트로 재시작하는 시도가 2회 연속 실패하여 자동 인계를 중단했습니다. 디버그 포트로 직접 실행하거나 감시 프로세스를 재시작하면 다시 활성화됩니다.'
    }
  },
  es: {
    restart_required: {
      title: 'Complemento listo para recuperarse',
      body: 'Antigravity {version} se ha actualizado. Cierra y vuelve a abrir Antigravity para restaurar Context Viewer automáticamente.'
    },
    ready_restart_required: {
      title: 'Complemento restaurado automáticamente',
      body: 'Context Viewer se restauró para Antigravity {version}. Reinicia Antigravity para aplicarlo.'
    },
    recovered: {
      title: 'Context Viewer restaurado',
      body: 'Context Viewer se restauró para Antigravity {version}. Vuelve a abrir o reinicia Antigravity para aplicarlo.'
    },
    incompatible: {
      title: 'Nueva versión de Antigravity aún no compatible',
      body: 'Antigravity {version} aún no es compatible con este complemento. El cliente original no se modificó; espera una actualización del complemento.'
    },
    locked_retry: {
      title: 'Esperando a que se cierre Antigravity',
      body: 'Los archivos de Antigravity {version} están en uso y permanecen intactos. Cierra Antigravity y espera unos segundos antes de volver a abrirlo.'
    },
    relaunch_stopped: {
      title: 'Reinicio automático con puerto de depuración pausado',
      body: 'Dos intentos consecutivos de reiniciar Antigravity con puerto de depuración fallaron y se detuvo la toma automática. Abre Antigravity manualmente con puerto de depuración o reinicia el servicio de vigilancia para reanudar.'
    }
  },
  fr: {
    restart_required: {
      title: 'Extension prête pour la récupération',
      body: 'Antigravity {version} a été mis à jour. Quittez puis rouvrez Antigravity pour restaurer Context Viewer automatiquement.'
    },
    ready_restart_required: {
      title: 'Extension restaurée automatiquement',
      body: 'Context Viewer a été restauré pour Antigravity {version}. Redémarrez Antigravity pour l’activer.'
    },
    recovered: {
      title: 'Context Viewer restauré',
      body: 'Context Viewer a été restauré pour Antigravity {version}. Rouvrez ou redémarrez Antigravity pour appliquer.'
    },
    incompatible: {
      title: 'Nouvelle version d’Antigravity non prise en charge',
      body: 'Antigravity {version} n’est pas encore compatible avec cette extension. Le client d’origine a été conservé ; veuillez attendre une mise à jour.'
    },
    locked_retry: {
      title: 'En attente de la fermeture d’Antigravity',
      body: 'Les fichiers d’Antigravity {version} sont occupés et intacts. Fermez Antigravity et attendez quelques secondes avant de le rouvrir.'
    },
    relaunch_stopped: {
      title: 'Relance automatique avec port de débogage suspendue',
      body: 'Deux tentatives consécutives de relancer Antigravity avec un port de débogage ont échoué ; la prise en charge automatique est arrêtée. Ouvrez Antigravity manuellement avec un port de débogage ou redémarrez le service watch pour reprendre.'
    }
  },
  de: {
    restart_required: {
      title: 'Plugin bereit zur automatischen Wiederherstellung',
      body: 'Antigravity {version} wurde aktualisiert. Beende und öffne Antigravity erneut, um Context Viewer automatisch wiederherzustellen.'
    },
    ready_restart_required: {
      title: 'Plugin automatisch wiederhergestellt',
      body: 'Context Viewer wurde für Antigravity {version} wiederhergestellt. Starte Antigravity neu, um es zu laden.'
    },
    recovered: {
      title: 'Context Viewer wiederhergestellt',
      body: 'Context Viewer wurde für Antigravity {version} wiederhergestellt. Öffne oder starte Antigravity neu.'
    },
    incompatible: {
      title: 'Neue Antigravity-Version noch nicht unterstützt',
      body: 'Antigravity {version} ist noch nicht mit diesem Plugin kompatibel. Der Original-Client blieb unverändert; bitte warte auf ein Plugin-Update.'
    },
    locked_retry: {
      title: 'Warte auf das Schließen von Antigravity',
      body: 'Dateien von Antigravity {version} sind belegt und unbeschädigt. Schließe Antigravity und warte einige Sekunden vor dem erneuten Öffnen.'
    },
    relaunch_stopped: {
      title: 'Automatischer Neustart mit Debug-Port pausiert',
      body: 'Zwei aufeinanderfolgende Versuche, Antigravity mit Debug-Port neu zu starten, sind fehlgeschlagen. Die automatische Übernahme wurde gestoppt. Öffne Antigravity manuell mit Debug-Port oder starte den Watch-Dienst neu, um fortzufahren.'
    }
  },
  'pt-BR': {
    restart_required: {
      title: 'Plugin pronto para recuperação automática',
      body: 'O Antigravity {version} foi atualizado. Feche e abra novamente o Antigravity para restaurar o Context Viewer automaticamente.'
    },
    ready_restart_required: {
      title: 'Plugin restaurado automaticamente',
      body: 'O Context Viewer foi restaurado para o Antigravity {version}. Reinicie o Antigravity para carregar.'
    },
    recovered: {
      title: 'Context Viewer restaurado',
      body: 'O Context Viewer foi restaurado para o Antigravity {version}. Reabra ou reinicie o Antigravity para aplicar.'
    },
    incompatible: {
      title: 'Nova versão do Antigravity ainda não suportada',
      body: 'O Antigravity {version} ainda não é compatível com este plugin. O cliente original foi mantido intacto; aguarde uma atualização do plugin.'
    },
    locked_retry: {
      title: 'Aguardando o fechamento do Antigravity',
      body: 'Os arquivos do Antigravity {version} estão em uso e intactos. Feche o Antigravity e aguarde alguns segundos antes de abrir novamente.'
    },
    relaunch_stopped: {
      title: 'Reinício automático com porta de depuração pausado',
      body: 'Duas tentativas consecutivas de reiniciar o Antigravity com porta de depuração falharam, interrompendo a retomada automática. Abra o Antigravity manualmente com porta de depuração ou reinicie o processo watch para retomar.'
    }
  },
  it: {
    restart_required: {
      title: 'Plugin pronto per il ripristino automatico',
      body: 'Antigravity {version} è stato aggiornato. Chiudi e riapri Antigravity per ripristinare Context Viewer automaticamente.'
    },
    ready_restart_required: {
      title: 'Plugin ripristinato automaticamente',
      body: 'Context Viewer è stato ripristinato per Antigravity {version}. Riavvia Antigravity per attivarlo.'
    },
    recovered: {
      title: 'Context Viewer ripristinato',
      body: 'Context Viewer è stato ripristinato per Antigravity {version}. Riapri o riavvia Antigravity per applicarlo.'
    },
    incompatible: {
      title: 'Nuova versione di Antigravity non ancora supportata',
      body: 'Antigravity {version} non è ancora compatibile con questo plugin. Il client originale non è stato modificato; attendi un aggiornamento.'
    },
    locked_retry: {
      title: 'In attesa della chiusura di Antigravity',
      body: 'I file di Antigravity {version} sono in uso e intatti. Chiudi Antigravity e attendi qualche secondo prima di riaprirlo.'
    },
    relaunch_stopped: {
      title: 'Riavvio automatico con porta di debug sospeso',
      body: 'Due tentativi consecutivi di riavviare Antigravity con porta di debug non sono riusciti, quindi la presa in carico automatica è stata fermata. Apri Antigravity manualmente con porta di debug o riavvia il servizio watch per riprendere.'
    }
  },
  ru: {
    restart_required: {
      title: 'Плагин готов к автовосстановлению',
      body: 'Antigravity {version} обновлён. Закройте и снова откройте Antigravity, чтобы Context Viewer восстановился автоматически.'
    },
    ready_restart_required: {
      title: 'Плагин автоматически восстановлен',
      body: 'Context Viewer восстановлен для Antigravity {version}. Перезапустите Antigravity для применения.'
    },
    recovered: {
      title: 'Context Viewer восстановлен',
      body: 'Context Viewer восстановлен для Antigravity {version}. Откройте или перезапустите Antigravity.'
    },
    incompatible: {
      title: 'Новая версия Antigravity пока не поддерживается',
      body: 'Antigravity {version} пока несовместим с этим плагином. Оригинальный клиент сохранён без изменений; дождитесь обновления плагина.'
    },
    locked_retry: {
      title: 'Ожидание закрытия Antigravity',
      body: 'Файлы Antigravity {version} заняты, исходные файлы не повреждены. Закройте Antigravity и подождите несколько секунд перед повторным запуском.'
    },
    relaunch_stopped: {
      title: 'Автоперезапуск с портом отладки приостановлен',
      body: 'Две попытки подряд перезапустить Antigravity с портом отладки не удались, автоматический перехват остановлен. Откройте Antigravity вручную с портом отладки или перезапустите службу watch для возобновления.'
    }
  },
  uk: {
    restart_required: {
      title: 'Плагін готовий до автовідновлення',
      body: 'Antigravity {version} оновлено. Закрийте та знову відкрийте Antigravity, щоб Context Viewer відновився автоматично.'
    },
    ready_restart_required: {
      title: 'Плагін автоматично відновлено',
      body: 'Context Viewer відновлено для Antigravity {version}. Перезапустіть Antigravity, щоб застосувати.'
    },
    recovered: {
      title: 'Context Viewer відновлено',
      body: 'Context Viewer відновлено для Antigravity {version}. Відкрийте або перезапустіть Antigravity.'
    },
    incompatible: {
      title: 'Нова версія Antigravity ще не підтримується',
      body: 'Antigravity {version} ще несумісний із цим плагіном. Оригінальний клієнт збережено без змін; зачекайте на оновлення плагіна.'
    },
    locked_retry: {
      title: 'Очікування закриття Antigravity',
      body: 'Файли Antigravity {version} зайняті, оригінал не пошкоджено. Закрийте Antigravity і зачекайте кілька секунд перед повторним відкриттям.'
    },
    relaunch_stopped: {
      title: 'Автоперезапуск із портом налагодження призупинено',
      body: 'Дві спроби поспіль перезапустити Antigravity із портом налагодження завершилися невдачею, автоматичне перехоплення зупинено. Відкрийте Antigravity вручну з портом налагодження або перезапустіть службу watch для відновлення.'
    }
  },
  ar: {
    restart_required: {
      title: 'الإضافة جاهزة للاستعادة التلقائية',
      body: 'تم تحديث Antigravity {version}. أغلق Antigravity وأعد فتحه لاستعادة Context Viewer تلقائياً.'
    },
    ready_restart_required: {
      title: 'تمت استعادة الإضافة تلقائياً',
      body: 'تمت استعادة Context Viewer لإصدار Antigravity {version}. أعد تشغيل Antigravity لتفعيلها.'
    },
    recovered: {
      title: 'تمت استعادة Context Viewer',
      body: 'تمت استعادة Context Viewer لإصدار Antigravity {version}. أعد فتح أو تشغيل Antigravity للتفعيل.'
    },
    incompatible: {
      title: 'إصدار Antigravity الجديد غير مدعوم بعد',
      body: 'إصدار Antigravity {version} غير متوافق مع الإضافة حالياً. تم الإبقاء على التطبيق الأصلي سليماً؛ يرجى انتظار تحديث الإضافة.'
    },
    locked_retry: {
      title: 'بانتظار إغلاق Antigravity',
      body: 'ملفات Antigravity {version} قيد الاستخدام ولم تتضرر. أغلق Antigravity وانتظر بضع ثوانٍ قبل إعادة فتحه.'
    },
    relaunch_stopped: {
      title: 'تم إيقاف إعادة التشغيل التلقائي بمنفذ التصحيح',
      body: 'فشلت محاولتان متتاليتان لإعادة تشغيل Antigravity بمنفذ التصحيح فتوقف الاستحواذ التلقائي. افتح Antigravity يدوياً بمنفذ التصحيح أو أعد تشغيل خدمة المراقبة للاستئناف.'
    }
  },
  hi: {
    restart_required: {
      title: 'प्लगइन स्वचालित पुनर्स्थापना के लिए तैयार',
      body: 'Antigravity {version} अपडेट हो गया है। Context Viewer को स्वचालित रूप से बहाल करने के लिए Antigravity को बंद करके फिर से खोलें।'
    },
    ready_restart_required: {
      title: 'प्लगइन स्वचालित रूप से बहाल हो गया',
      body: 'Antigravity {version} के लिए Context Viewer बहाल कर दिया गया है। इसे लागू करने के लिए Antigravity को पुनः प्रारंभ करें।'
    },
    recovered: {
      title: 'Context Viewer बहाल हो गया',
      body: 'Antigravity {version} के लिए Context Viewer बहाल किया गया। लागू करने के लिए Antigravity को पुनः खोलें या प्रारंभ करें।'
    },
    incompatible: {
      title: 'नया Antigravity संस्करण अभी समर्थित नहीं है',
      body: 'Antigravity {version} अभी इस प्लगइन के अनुकूल नहीं है। मूल क्लाइंट सुरक्षित है; कृपया प्लगइन अपडेट की प्रतीक्षा करें।'
    },
    locked_retry: {
      title: 'Antigravity बंद होने की प्रतीक्षा है',
      body: 'Antigravity {version} की फ़ाइलें व्यस्त हैं और सुरक्षित हैं। Antigravity को बंद करें और पुनः खोलने से पहले कुछ सेकंड प्रतीक्षा करें।'
    },
    relaunch_stopped: {
      title: 'डीबग पोर्ट के साथ स्वचालित पुनःप्रारंभ रोका गया',
      body: 'Antigravity को डीबग पोर्ट के साथ पुनःप्रारंभ करने के लगातार दो प्रयास विफल रहे, इसलिए स्वचालित अधिग्रहण रोक दिया गया है। पुनः सक्रिय करने के लिए Antigravity को डीबग पोर्ट के साथ स्वयं खोलें या watch सेवा पुनः प्रारंभ करें।'
    }
  },
  id: {
    restart_required: {
      title: 'Plugin siap dipulihkan otomatis',
      body: 'Antigravity {version} telah diperbarui. Tutup lalu buka kembali Antigravity untuk memulihkan Context Viewer secara otomatis.'
    },
    ready_restart_required: {
      title: 'Plugin berhasil dipulihkan otomatis',
      body: 'Context Viewer telah dipulihkan untuk Antigravity {version}. Mulai ulang Antigravity untuk menerapkannya.'
    },
    recovered: {
      title: 'Context Viewer dipulihkan',
      body: 'Context Viewer telah dipulihkan untuk Antigravity {version}. Buka kembali atau mulai ulang Antigravity.'
    },
    incompatible: {
      title: 'Versi baru Antigravity belum didukung',
      body: 'Antigravity {version} belum kompatibel dengan plugin ini. Klien asli tetap aman; harap tunggu pembaruan plugin.'
    },
    locked_retry: {
      title: 'Menunggu Antigravity ditutup',
      body: 'File Antigravity {version} sedang digunakan dan tetap utuh. Tutup Antigravity dan tunggu beberapa detik sebelum membuka kembali.'
    },
    relaunch_stopped: {
      title: 'Mulai ulang otomatis dengan port debug dijeda',
      body: 'Dua percobaan berturut-turut untuk memulai ulang Antigravity dengan port debug gagal, sehingga pengambilalihan otomatis dihentikan. Buka Antigravity secara manual dengan port debug atau mulai ulang layanan watch untuk melanjutkan.'
    }
  },
  vi: {
    restart_required: {
      title: 'Plugin đã sẵn sàng tự khôi phục',
      body: 'Antigravity {version} vừa được cập nhật. Hãy thoát và mở lại Antigravity để tự động khôi phục Context Viewer.'
    },
    ready_restart_required: {
      title: 'Plugin đã được tự động khôi phục',
      body: 'Context Viewer đã được khôi phục cho Antigravity {version}. Khởi động lại Antigravity để áp dụng.'
    },
    recovered: {
      title: 'Đã khôi phục Context Viewer',
      body: 'Context Viewer đã được khôi phục cho Antigravity {version}. Mở lại hoặc khởi động lại Antigravity để sử dụng.'
    },
    incompatible: {
      title: 'Phiên bản Antigravity mới chưa được hỗ trợ',
      body: 'Antigravity {version} chưa tương thích với plugin này. Ứng dụng gốc vẫn nguyên vẹn; vui lòng chờ bản cập nhật plugin.'
    },
    locked_retry: {
      title: 'Đang chờ Antigravity đóng lại',
      body: 'Tệp của Antigravity {version} đang bận và không bị hỏng. Hãy đóng Antigravity và đợi vài giây trước khi mở lại.'
    },
    relaunch_stopped: {
      title: 'Đã tạm dừng tự khởi động lại kèm cổng gỡ lỗi',
      body: 'Hai lần liên tiếp khởi động lại Antigravity kèm cổng gỡ lỗi đều thất bại nên đã dừng tự động tiếp quản. Hãy mở Antigravity thủ công với cổng gỡ lỗi hoặc khởi động lại tiến trình watch để tiếp tục.'
    }
  },
  th: {
    restart_required: {
      title: 'ปลั๊กอินพร้อมกู้คืนอัตโนมัติแล้ว',
      body: 'ตรวจพบการอัปเดต Antigravity {version} ปิดแล้วเปิด Antigravity ใหม่เพื่อกู้คืน Context Viewer อัตโนมัติ'
    },
    ready_restart_required: {
      title: 'กู้คืนปลั๊กอินอัตโนมัติเรียบร้อยแล้ว',
      body: 'กู้คืน Context Viewer สำหรับ Antigravity {version} เรียบร้อยแล้ว รีสตาร์ท Antigravity เพื่อเริ่มใช้งาน'
    },
    recovered: {
      title: 'กู้คืน Context Viewer เรียบร้อยแล้ว',
      body: 'กู้คืน Context Viewer สำหรับ Antigravity {version} แล้ว เปิดใหม่หรือรีสตาร์ท Antigravity เพื่อใช้งาน'
    },
    incompatible: {
      title: 'ยังไม่รองรับ Antigravity เวอร์ชันใหม่นี้',
      body: 'Antigravity {version} ยังไม่รองรับกับปลั๊กอินนี้ โปรแกรมต้นฉบับไม่ได้รับผลกระทบ กรุณารออัปเดตปลั๊กอิน'
    },
    locked_retry: {
      title: 'กำลังรอให้ปิด Antigravity',
      body: 'ไฟล์ของ Antigravity {version} กำลังถูกใช้งานและไม่ได้เสียหาย กรุณาปิด Antigravity แล้วรอสักครู่ก่อนเปิดใหม่'
    },
    relaunch_stopped: {
      title: 'หยุดการรีสตาร์ทอัตโนมัติพร้อมพอร์ตดีบักชั่วคราว',
      body: 'พยายามรีสตาร์ท Antigravity พร้อมพอร์ตดีบักไม่สำเร็จติดต่อกัน 2 ครั้ง จึงหยุดการเชื่อมต่ออัตโนมัติ กรุณาเปิด Antigravity พร้อมพอร์ตดีบักด้วยตนเอง หรือรีสตาร์ทบริการ watch เพื่อกลับมาทำงานต่อ'
    }
  },
  tr: {
    restart_required: {
      title: 'Eklenti otomatik kurtarma için hazır',
      body: 'Antigravity {version} güncellendi. Context Viewer’ı otomatik olarak geri yüklemek için Antigravity’yi kapatıp yeniden açın.'
    },
    ready_restart_required: {
      title: 'Eklenti otomatik olarak kurtarıldı',
      body: 'Antigravity {version} için Context Viewer geri yüklendi. Etkinleştirmek için Antigravity’yi yeniden başlatın.'
    },
    recovered: {
      title: 'Context Viewer geri yüklendi',
      body: 'Antigravity {version} için Context Viewer geri yüklendi. Uygulamak için Antigravity’yi yeniden açın veya başlatın.'
    },
    incompatible: {
      title: 'Yeni Antigravity sürümü henüz desteklenmiyor',
      body: 'Antigravity {version} henüz bu eklentiyle uyumlu değil. Orijinal istemci korundu; lütfen eklenti güncellemesini bekleyin.'
    },
    locked_retry: {
      title: 'Antigravity’nin kapanması bekleniyor',
      body: 'Antigravity {version} dosyaları kullanımda ve zarar görmedi. Antigravity’yi kapatıp yeniden açmadan önce birkaç saniye bekleyin.'
    },
    relaunch_stopped: {
      title: 'Hata ayıklama portu ile otomatik yeniden başlatma duraklatıldı',
      body: 'Antigravity’yi hata ayıklama portu ile yeniden başlatma girişimi art arda 2 kez başarısız oldu ve otomatik devralma durduruldu. Devam etmek için Antigravity’yi hata ayıklama portu ile manuel açın veya watch hizmetini yeniden başlatın.'
    }
  },
  nl: {
    restart_required: {
      title: 'Plug-in klaar voor automatisch herstel',
      body: 'Antigravity {version} is bijgewerkt. Sluit Antigravity af en open het opnieuw om Context Viewer automatisch te herstellen.'
    },
    ready_restart_required: {
      title: 'Plug-in automatisch hersteld',
      body: 'Context Viewer is hersteld voor Antigravity {version}. Herstart Antigravity om de plug-in te laden.'
    },
    recovered: {
      title: 'Context Viewer hersteld',
      body: 'Context Viewer is hersteld voor Antigravity {version}. Open of herstart Antigravity om toe te passen.'
    },
    incompatible: {
      title: 'Nieuwe Antigravity-versie nog niet ondersteund',
      body: 'Antigravity {version} is nog niet compatibel met deze plug-in. De originele client is ongewijzigd gebleven; wacht op een update.'
    },
    locked_retry: {
      title: 'Wachten tot Antigravity wordt gesloten',
      body: 'Bestanden van Antigravity {version} zijn in gebruik en onbeschadigd. Sluit Antigravity en wacht enkele seconden voordat je het opnieuw opent.'
    },
    relaunch_stopped: {
      title: 'Automatisch herstarten met debugpoort gepauzeerd',
      body: 'Twee opeenvolgende pogingen om Antigravity met een debugpoort te herstarten zijn mislukt; automatische overname is gestopt. Open Antigravity handmatig met een debugpoort of herstart de watch-daemon om te hervatten.'
    }
  },
  pl: {
    restart_required: {
      title: 'Wtyczka gotowa do automatycznego przywrócenia',
      body: 'Antigravity {version} został zaktualizowany. Zamknij i ponownie otwórz Antigravity, aby automatycznie przywrócić Context Viewer.'
    },
    ready_restart_required: {
      title: 'Wtyczka została automatycznie przywrócona',
      body: 'Context Viewer został przywrócony dla Antigravity {version}. Uruchom ponownie Antigravity, aby zastosować.'
    },
    recovered: {
      title: 'Przywrócono Context Viewer',
      body: 'Context Viewer został przywrócony dla Antigravity {version}. Otwórz ponownie lub uruchom ponownie Antigravity.'
    },
    incompatible: {
      title: 'Nowa wersja Antigravity nie jest jeszcze obsługiwana',
      body: 'Antigravity {version} nie jest jeszcze zgodny z tą wtyczką. Oryginalny klient pozostał nienaruszony; poczekaj na aktualizację wtyczki.'
    },
    locked_retry: {
      title: 'Oczekiwanie na zamknięcie Antigravity',
      body: 'Pliki Antigravity {version} są używane i nienaruszone. Zamknij Antigravity i odczekaj kilka sekund przed ponownym otwarciem.'
    },
    relaunch_stopped: {
      title: 'Wstrzymano automatyczny restart z portem debugowania',
      body: 'Dwie kolejne próby ponownego uruchomienia Antigravity z portem debugowania nie powiodły się, więc automatyczne przejmowanie zostało zatrzymane. Otwórz Antigravity ręcznie z portem debugowania lub zrestartuj usługę watch, aby wznowić.'
    }
  },
  'nb-NO': {
    restart_required: {
      title: 'Tillegg klart for automatisk gjenoppretting',
      body: 'Antigravity {version} ble oppdatert. Avslutt og åpne Antigravity på nytt for å gjenopprette Context Viewer automatisk.'
    },
    ready_restart_required: {
      title: 'Tillegg automatisk gjenopprettet',
      body: 'Context Viewer er gjenopprettet for Antigravity {version}. Start Antigravity på nytt for å aktivere det.'
    },
    recovered: {
      title: 'Context Viewer gjenopprettet',
      body: 'Context Viewer er gjenopprettet for Antigravity {version}. Åpne eller start Antigravity på nytt for å ta det i bruk.'
    },
    incompatible: {
      title: 'Ny versjon av Antigravity støttes ikke ennå',
      body: 'Antigravity {version} er ennå ikke kompatibel med dette tillegget. Den originale klienten er bevart uendret; vent på en oppdatering av tillegget.'
    },
    locked_retry: {
      title: 'Venter på at Antigravity lukkes',
      body: 'Filene til Antigravity {version} er i bruk og uskadde. Lukk Antigravity og vent noen sekunder før du åpner den igjen.'
    },
    relaunch_stopped: {
      title: 'Automatisk omstart med feilsøkingsport satt på pause',
      body: 'To påfølgende forsøk på å starte Antigravity på nytt med feilsøkingsport mislyktes, så automatisk overtakelse ble stoppet. Åpne Antigravity manuelt med feilsøkingsport eller start watch-tjenesten på nytt for å fortsette.'
    }
  },
  'es-419': {
    restart_required: {
      title: 'Complemento listo para recuperación automática',
      body: 'Se actualizó Antigravity {version}. Cierra y vuelve a abrir Antigravity para restaurar Context Viewer automáticamente.'
    },
    ready_restart_required: {
      title: 'Complemento recuperado automáticamente',
      body: 'Se restauró Context Viewer para Antigravity {version}. Reinicia Antigravity para cargarlo.'
    },
    recovered: {
      title: 'Context Viewer restaurado automáticamente',
      body: 'Se restauró Context Viewer para Antigravity {version}. Vuelve a abrir o reinicia Antigravity para aplicarlo.'
    },
    incompatible: {
      title: 'La nueva versión de Antigravity aún no es compatible',
      body: 'Antigravity {version} todavía no es compatible con este complemento. El cliente original permanece intacto; espera una actualización del complemento.'
    },
    locked_retry: {
      title: 'Esperando a que se cierre Antigravity',
      body: 'Los archivos de Antigravity {version} están en uso y sin daños. Cierra Antigravity y espera unos segundos a que termine la recuperación antes de abrirlo otra vez.'
    },
    relaunch_stopped: {
      title: 'Se pausó el reinicio automático con puerto de depuración',
      body: 'Fallaron dos intentos seguidos de reiniciar Antigravity con puerto de depuración y se detuvo la toma automática. Abre Antigravity manualmente con puerto de depuración o reinicia el servicio de monitoreo para continuar.'
    }
  },
  bn: {
    restart_required: {
      title: 'স্বয়ংক্রিয় পুনরুদ্ধারের জন্য প্লাগইন প্রস্তুত',
      body: 'Antigravity {version} আপডেট হয়েছে। স্বয়ংক্রিয়ভাবে Context Viewer ফিরিয়ে আনতে Antigravity বন্ধ করে আবার খুলুন।'
    },
    ready_restart_required: {
      title: 'প্লাগইন স্বয়ংক্রিয়ভাবে পুনরুদ্ধার হয়েছে',
      body: 'Antigravity {version}-এর জন্য Context Viewer পুনরুদ্ধার করা হয়েছে। এটি লোড করতে Antigravity রিস্টার্ট করুন।'
    },
    recovered: {
      title: 'Context Viewer স্বয়ংক্রিয়ভাবে পুনরুদ্ধার হয়েছে',
      body: 'Antigravity {version}-এর জন্য Context Viewer পুনরুদ্ধার করা হয়েছে। কার্যকর করতে Antigravity পুনরায় খুলুন বা রিস্টার্ট করুন।'
    },
    incompatible: {
      title: 'Antigravity-এর নতুন সংস্করণ এখনো সমর্থিত নয়',
      body: 'Antigravity {version} এখনো এই প্লাগইনের সাথে সামঞ্জস্যপূর্ণ নয়। মূল ক্লায়েন্ট অক্ষত রাখা হয়েছে; অনুগ্রহ করে প্লাগইন আপডেটের জন্য অপেক্ষা করুন।'
    },
    locked_retry: {
      title: 'Antigravity বন্ধ হওয়ার অপেক্ষায় রয়েছে',
      body: 'Antigravity {version}-এর ফাইলগুলো ব্যবহৃত হচ্ছে এবং অক্ষত আছে। পুনরুদ্ধার শেষ করার জন্য Antigravity বন্ধ করে কয়েক সেকেন্ড অপেক্ষা করে আবার খুলুন।'
    },
    relaunch_stopped: {
      title: 'ডিবাগ পোর্টসহ স্বয়ংক্রিয় পুনরায় চালু বিরত রয়েছে',
      body: 'ডিবাগ পোর্টসহ Antigravity পুনরায় চালু করার পরপর দুটি প্রচেষ্টা ব্যর্থ হওয়ায় স্বয়ংক্রিয় নিয়ন্ত্রণ বন্ধ করা হয়েছে। ডিবাগ পোর্টসহ ম্যানুয়ালি Antigravity খুলুন অথবা পুনরায় শুরু করতে watch সার্ভিস রিস্টার্ট করুন।'
    }
  },
  cs: {
    restart_required: {
      title: 'Doplněk je připraven k automatické obnově',
      body: 'Antigravity {version} byl aktualizován. Ukončete a znovu otevřete Antigravity, aby se Context Viewer automaticky obnovil.'
    },
    ready_restart_required: {
      title: 'Doplněk byl automaticky obnoven',
      body: 'Context Viewer byl obnoven pro Antigravity {version}. Restartujte Antigravity pro jeho načtení.'
    },
    recovered: {
      title: 'Context Viewer byl obnoven',
      body: 'Context Viewer byl obnoven pro Antigravity {version}. Znovu otevřete nebo restartujte Antigravity pro použití.'
    },
    incompatible: {
      title: 'Nová verze Antigravity zatím není podporována',
      body: 'Antigravity {version} zatím není s tímto doplňkem kompatibilní. Původní klient zůstal beze změny; vyčkejte prosím na aktualizaci doplňku.'
    },
    locked_retry: {
      title: 'Čekání na zavření Antigravity',
      body: 'Soubory Antigravity {version} jsou používány a zůstaly nepoškozené. Zavřete Antigravity a před opětovným otevřením vyčkejte několik sekund.'
    },
    relaunch_stopped: {
      title: 'Automatický restart s ladicím portem byl pozastaven',
      body: 'Dva po sobě jdoucí pokusy o restart Antigravity s ladicím portem selhaly, takže automatické převzetí bylo zastaveno. Otevřete Antigravity ručně s ladicím portem nebo restartujte službu watch.'
    }
  },
  fi: {
    restart_required: {
      title: 'Lisäosa on valmis automaattiseen palautukseen',
      body: 'Antigravity {version} päivitettiin. Sulje ja avaa Antigravity uudelleen palauttaaksesi Context Viewerin automaattisesti.'
    },
    ready_restart_required: {
      title: 'Lisäosa palautettiin automaattisesti',
      body: 'Context Viewer on palautettu Antigravity {version} -versiolle. Käynnistä Antigravity uudelleen ottaaksesi sen käyttöön.'
    },
    recovered: {
      title: 'Context Viewer palautettu',
      body: 'Context Viewer palautettiin Antigravity {version} -versiolle. Avaa tai käynnistä Antigravity uudelleen.'
    },
    incompatible: {
      title: 'Uutta Antigravity-versiota ei vielä tueta',
      body: 'Antigravity {version} ei ole vielä yhteensopiva tämän lisäosan kanssa. Alkuperäinen sovellus jätettiin ennalleen; odota lisäosan päivitystä.'
    },
    locked_retry: {
      title: 'Odotetaan Antigravityn sulkemista',
      body: 'Antigravity {version} -tiedostot ovat käytössä ja ehjiä. Sulje Antigravity ja odota muutama sekunti ennen uudelleenavaamista.'
    },
    relaunch_stopped: {
      title: 'Automaattinen uudelleenkäynnistys virheenkorjausportilla keskeytetty',
      body: 'Kaksi peräkkäistä yritystä käynnistää Antigravity uudelleen virheenkorjausportilla epäonnistui, joten automaattinen haltuunotto pysäytettiin. Avaa Antigravity manuaalisesti virheenkorjausportilla tai käynnistä watch-palvelu uudelleen.'
    }
  },
  fil: {
    restart_required: {
      title: 'Handa na ang plugin para sa awtomatikong pagbawi',
      body: 'Na-update ang Antigravity {version}. Isara at buksan muli ang Antigravity upang awtomatikong maibalik ang Context Viewer.'
    },
    ready_restart_required: {
      title: 'Awtomatikong naibalik ang plugin',
      body: 'Naibalik na ang Context Viewer para sa Antigravity {version}. I-restart ang Antigravity upang ma-load ito.'
    },
    recovered: {
      title: 'Naibalik ang Context Viewer',
      body: 'Naibalik ang Context Viewer para sa Antigravity {version}. Buksan muli o i-restart ang Antigravity upang mailapat.'
    },
    incompatible: {
      title: 'Hindi pa suportado ang bagong bersyon ng Antigravity',
      body: 'Hindi pa tugma ang Antigravity {version} sa plugin na ito. Hindi ginalaw ang orihinal na kliyente; mangyaring maghintay ng update sa plugin.'
    },
    locked_retry: {
      title: 'Naghihintay na maisara ang Antigravity',
      body: 'Kasalukuyang ginagamit at ligtas ang mga file ng Antigravity {version}. Isara ang Antigravity at maghintay ng ilang segundo bago buksan muli.'
    },
    relaunch_stopped: {
      title: 'Naka-pause ang awtomatikong pag-relaunch na may debug port',
      body: 'Nabigo ang dalawang magkasunod na pagtatangkang i-relaunch ang Antigravity nang may debug port kaya itinigil ang awtomatikong takeover. Buksan nang manu-mano ang Antigravity gamit ang debug port o i-restart ang watch daemon.'
    }
  },
  kk: {
    restart_required: {
      title: 'Плагин автоматты қалпына келтіруге дайын',
      body: 'Antigravity {version} жаңартылды. Context Viewer автоматты түрде қалпына келуі үшін Antigravity қолданбасын жауып, қайта ашыңыз.'
    },
    ready_restart_required: {
      title: 'Плагин автоматты түрде қалпына келтірілді',
      body: 'Antigravity {version} үшін Context Viewer қалпына келтірілді. Іске қосу үшін Antigravity қолданбасын қайта қосыңыз.'
    },
    recovered: {
      title: 'Context Viewer қалпына келтірілді',
      body: 'Antigravity {version} үшін Context Viewer қалпына келтірілді. Қолдану үшін Antigravity қолданбасын қайта ашыңыз немесе қайта қосыңыз.'
    },
    incompatible: {
      title: 'Antigravity жаңа нұсқасы әзірге қолдау таппайды',
      body: 'Antigravity {version} осы плагинмен әзірге үйлесімді емес. Бастапқы клиент өзгеріссіз сақталды; плагин жаңартуын күтіңіз.'
    },
    locked_retry: {
      title: 'Antigravity жабылуын күтуде',
      body: 'Antigravity {version} файлдары бос емес және бүлінбеген. Antigravity қолданбасын жауып, қайта ашпас бұрын бірнеше секунд күтіңіз.'
    },
    relaunch_stopped: {
      title: 'Жөндеу портымен автоматты қайта қосу уақытша тоқтатылды',
      body: 'Antigravity қолданбасын жөндеу портымен қайта қосудың қатарынан екі әрекеті сәтсіз аяқталып, автоматты басқару тоқтатылды. Antigravity қолданбасын жөндеу портымен қолмен ашыңыз немесе watch қызметін қайта қосыңыз.'
    }
  },
  ms: {
    restart_required: {
      title: 'Pemalam sedia untuk pemulihan automatik',
      body: 'Antigravity {version} telah dikemas kini. Tutup dan buka semula Antigravity untuk memulihkan Context Viewer secara automatik.'
    },
    ready_restart_required: {
      title: 'Pemalam dipulihkan secara automatik',
      body: 'Context Viewer telah dipulihkan untuk Antigravity {version}. Mulakan semula Antigravity untuk memuatkannya.'
    },
    recovered: {
      title: 'Context Viewer telah dipulihkan',
      body: 'Context Viewer telah dipulihkan untuk Antigravity {version}. Buka semula atau mulakan semula Antigravity untuk menggunakannya.'
    },
    incompatible: {
      title: 'Versi baharu Antigravity belum disokong',
      body: 'Antigravity {version} belum serasi dengan pemalam ini. Klien asal kekal tidak disentuh; sila tunggu kemas kini pemalam.'
    },
    locked_retry: {
      title: 'Menunggu Antigravity ditutup',
      body: 'Fail Antigravity {version} sedang digunakan dan kekal utuh. Tutup Antigravity dan tunggu beberapa saat sebelum membuka semula.'
    },
    relaunch_stopped: {
      title: 'Pelancaran semula automatik dengan port nyahpepijat dijeda',
      body: 'Dua percubaan berturut-turut untuk melancarkan semula Antigravity dengan port nyahpepijat gagal, maka pengambilalihan automatik dihentikan. Buka Antigravity secara manual dengan port nyahpepijat atau mulakan semula perkhidmatan watch.'
    }
  },
  ro: {
    restart_required: {
      title: 'Extensia este pregătită pentru recuperare automată',
      body: 'Antigravity {version} a fost actualizat. Închideți și redeschideți Antigravity pentru a restaura automat Context Viewer.'
    },
    ready_restart_required: {
      title: 'Extensie restaurată automat',
      body: 'Context Viewer a fost restaurat pentru Antigravity {version}. Reporniți Antigravity pentru a-l încărca.'
    },
    recovered: {
      title: 'Context Viewer a fost restaurat',
      body: 'Context Viewer a fost restaurat pentru Antigravity {version}. Redeschideți sau reporniți Antigravity pentru aplicare.'
    },
    incompatible: {
      title: 'Noua versiune Antigravity nu este încă acceptată',
      body: 'Antigravity {version} nu este încă compatibil cu această extensie. Clientul original a rămas nemodificat; așteptați o actualizare a extensiei.'
    },
    locked_retry: {
      title: 'Se așteaptă închiderea Antigravity',
      body: 'Fișierele Antigravity {version} sunt în uz și intacte. Închideți Antigravity și așteptați câteva secunde înainte de redeschidere.'
    },
    relaunch_stopped: {
      title: 'Repornirea automată cu port de depanare a fost întreruptă',
      body: 'Două încercări consecutive de repornire a Antigravity cu port de depanare au eșuat, astfel preluarea automată s-a oprit. Deschideți manual Antigravity cu port de depanare sau reporniți serviciul watch.'
    }
  },
  si: {
    restart_required: {
      title: 'ප්ලගිනය ස්වයංක්‍රීය ප්‍රතිසාධනය සඳහා සූදානම්',
      body: 'Antigravity {version} යාවත්කාලීන කරන ලදී. Context Viewer ස්වයංක්‍රීයව ප්‍රතිසාධනය කිරීමට Antigravity වසා නැවත විවෘත කරන්න.'
    },
    ready_restart_required: {
      title: 'ප්ලගිනය ස්වයංක්‍රීයව ප්‍රතිසාධනය විය',
      body: 'Antigravity {version} සඳහා Context Viewer ප්‍රතිසාධනය කර ඇත. එය ක්‍රියාත්මක කිරීමට Antigravity නැවත ආරම්භ කරන්න.'
    },
    recovered: {
      title: 'Context Viewer ප්‍රතිසාධනය කරන ලදී',
      body: 'Antigravity {version} සඳහා Context Viewer ප්‍රතිසාධනය විය. යෙදීමට Antigravity නැවත විවෘත කරන්න හෝ නැවත ආරම්භ කරන්න.'
    },
    incompatible: {
      title: 'නව Antigravity සංස්කරණයට තවම සහාය නොදක්වයි',
      body: 'Antigravity {version} තවමත් මෙම ප්ලගිනය සමඟ නොගැලපේ. මුල් යෙදුම නොවෙනස්ව තබා ඇත; කරුණාකර ප්ලගින යාවත්කාලීනයක් තෙක් රැඳී සිටින්න.'
    },
    locked_retry: {
      title: 'Antigravity වැසෙන තෙක් රැඳී සිටියි',
      body: 'Antigravity {version} ගොනු දැනට භාවිතයේ පවතින අතර ආරක්ෂිතයි. Antigravity වසා තත්පර කිහිපයක් රැඳී සිට නැවත විවෘත කරන්න.'
    },
    relaunch_stopped: {
      title: 'දෝෂහරණ පෝට් සමඟ ස්වයංක්‍රීය නැවත ආරම්භය තාවකාලිකව නවතා ඇත',
      body: 'දෝෂහරණ පෝට් සමඟ Antigravity නැවත ආරම්භ කිරීමේ අනුක්‍රමික උත්සාහ දෙකක් අසාර්ථක වූ බැවින් ස්වයංක්‍රීය පවරා ගැනීම නතර විය. දෝෂහරණ පෝට් සමඟ අතින් විවෘත කරන්න හෝ watch සේවාව නැවත ආරම්භ කරන්න.'
    }
  },
  sv: {
    restart_required: {
      title: 'Tillägget är redo för automatisk återställning',
      body: 'Antigravity {version} har uppdaterats. Avsluta och öppna Antigravity igen för att återställa Context Viewer automatiskt.'
    },
    ready_restart_required: {
      title: 'Tillägget återställdes automatiskt',
      body: 'Context Viewer har återställts för Antigravity {version}. Starta om Antigravity för att läsa in det.'
    },
    recovered: {
      title: 'Context Viewer återställd',
      body: 'Context Viewer återställdes för Antigravity {version}. Öppna eller starta om Antigravity för att verkställa.'
    },
    incompatible: {
      title: 'Ny version av Antigravity stöds ännu inte',
      body: 'Antigravity {version} är ännu inte kompatibel med detta tillägg. Originalklienten lämnades orörd; invänta en uppdatering av tillägget.'
    },
    locked_retry: {
      title: 'Väntar på att Antigravity ska stängas',
      body: 'Filer för Antigravity {version} används och är oskadda. Stäng Antigravity och vänta några sekunder innan du öppnar det igen.'
    },
    relaunch_stopped: {
      title: 'Automatisk omstart med felsökningsport pausad',
      body: 'Två på varandra följande försök att starta om Antigravity med felsökningsport misslyckades, så automatiskt övertagande stoppades. Öppna Antigravity manuellt med felsökningsport eller starta om watch-tjänsten.'
    }
  },
  uz: {
    restart_required: {
      title: 'Plagin avtomatik tiklashga tayyor',
      body: 'Antigravity {version} yangilandi. Context Viewer avtomatik tiklanishi uchun Antigravity dasturini yopib, qayta oching.'
    },
    ready_restart_required: {
      title: 'Plagin avtomatik tiklandi',
      body: 'Antigravity {version} uchun Context Viewer tiklandi. Uni yuklash uchun Antigravity dasturini qayta ishga tushiring.'
    },
    recovered: {
      title: 'Context Viewer tiklandi',
      body: 'Antigravity {version} uchun Context Viewer tiklandi. Qo‘llash uchun Antigravity dasturini qayta oching yoki qayta ishga tushiring.'
    },
    incompatible: {
      title: 'Antigravity yangi talqini hali qo‘llab-quvvatlanmaydi',
      body: 'Antigravity {version} hozircha ushbu plagin bilan mos emas. Asl mijoz o‘zgarishsiz qoldirildi; iltimos, plagin yangilanishini kuting.'
    },
    locked_retry: {
      title: 'Antigravity yopilishi kutilmoqda',
      body: 'Antigravity {version} fayllari band va shikastlanmagan. Antigravity dasturini yoping va qayta ochishdan oldin bir necha soniya kuting.'
    },
    relaunch_stopped: {
      title: 'Nosozliklarni tuzatish porti bilan avtomatik qayta ishga tushirish to‘xtatildi',
      body: 'Antigravity dasturini nosozliklarni tuzatish porti bilan qayta ishga tushirish bo‘yicha ketma-ket ikki urinish muvaffaqiyatsiz tugadi. Dasturni port bilan qo‘lda oching yoki watch xizmatini qayta ishga tushiring.'
    }
  }
});

function normalizeNotificationLang(raw) {
  const s = String(raw || '').trim().replace(/_/g, '-');
  if (!s) return null;
  const low = s.toLowerCase();
  if (low === 'follow' || low === 'auto' || low === 'default') return null;
  const exact = SUPPORTED_NOTIFICATION_LANGS.find(code => code.toLowerCase() === low);
  if (exact) return exact;
  if (low.startsWith('zh-tw') || low.startsWith('zh-hk') || low.startsWith('zh-mo') || low.startsWith('zh-hant')) return 'zh-TW';
  if (low.startsWith('zh')) return 'zh-CN';
  if (low.startsWith('pt')) return 'pt-BR';
  if (low === 'nb' || low.startsWith('nb-') || low === 'no' || low.startsWith('no-')) return 'nb-NO';
  if (low.startsWith('es-')) {
    const region = low.slice(3).split('-')[0];
    return LATAM_SPANISH_REGIONS.has(region) ? 'es-419' : 'es';
  }
  if (low === 'tl' || low.startsWith('tl-') || low === 'fil' || low.startsWith('fil-')) return 'fil';
  if (low === 'cz' || low === 'cs' || low.startsWith('cs-')) return 'cs';
  const base = low.split('-')[0];
  const prefixHit = SUPPORTED_NOTIFICATION_LANGS.find(code => code.toLowerCase() === base);
  return prefixHit || null;
}

function readPanelLanguageFromDisk(options = {}) {
  const candidates = [];
  if (options.settingsPath) candidates.push(path.resolve(String(options.settingsPath)));
  if (options.agDir) candidates.push(path.join(path.resolve(String(options.agDir)), 'custom_plan_v1.json'));
  const home = options.homeDir || os.homedir();
  candidates.push(path.join(home, '.gemini', 'antigravity', 'custom_plan_v1.json'));
  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue;
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      const rawLang = parsed?.uiPreferences?.panelLanguage;
      if (typeof rawLang === 'string' && rawLang.trim()) {
        return rawLang.trim();
      }
      continue;
    } catch {}
  }
  return '';
}

function readClientLanguageFromDisk(options = {}) {
  try {
    const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
    const modulesPath = path.join(stateDir, 'modules.json');
    if (!fs.existsSync(modulesPath)) return null;
    const raw = JSON.parse(fs.readFileSync(modulesPath, 'utf8'));
    const ch = raw?.modules?.chinese;
    if (!ch || typeof ch !== 'object') return null;
    if (ch.enabled === true) {
      return normalizeNotificationLang(ch.language || 'zh-CN');
    }
    if (ch.enabled === false && typeof ch.language === 'string' && ch.language.trim()) {
      return normalizeNotificationLang(ch.language);
    }
  } catch {}
  return null;
}

function detectSystemLanguage(options = {}) {
  const rawList = [
    options.systemLocale,
    process.env.LC_ALL,
    process.env.LC_MESSAGES,
    process.env.LANG
  ];
  try {
    rawList.push(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {}
  for (const cand of rawList) {
    const norm = normalizeNotificationLang(cand);
    if (norm) return norm;
  }
  return 'en';
}

function resolveNotificationLanguage(options = {}) {
  const explicit = normalizeNotificationLang(options.lang);
  if (explicit) return explicit;
  const rawPanel = readPanelLanguageFromDisk(options);
  const panelNorm = normalizeNotificationLang(rawPanel);
  if (panelNorm) return panelNorm;
  const clientLang = readClientLanguageFromDisk(options);
  if (clientLang) return clientLang;
  return detectSystemLanguage(options);
}

function formatGuardNotification(kind, vars = {}, options = {}) {
  const lang = resolveNotificationLanguage(options);
  const pack = GUARD_NOTIFICATION_LOCALES[lang] || GUARD_NOTIFICATION_LOCALES.en;
  const entry = pack[kind] || GUARD_NOTIFICATION_LOCALES.en[kind] || {
    title: WINDOWS_TOAST_DISPLAY_NAME,
    body: ''
  };
  const ver = String(vars?.version || '').trim();
  const fill = (tpl) => String(tpl || '')
    .replace(/\{version\}/g, ver)
    .replace(/\s{2,}/g, ' ')
    .trim();
  return {
    lang,
    kind: String(kind || 'info'),
    title: fill(entry.title),
    body: fill(entry.body)
  };
}

function ensureWindowsNotificationAppId(options = {}) {
  const platform = options.platform || process.platform;
  if (platform !== 'win32') return { ok: true, skipped: true };
  if (isTestEnvironment() && typeof options._execFileSync !== 'function' && options.bypassTestShortCircuit !== true) {
    return { ok: true, skippedInTest: true };
  }
  const execFn = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
  try {
    execFn('reg.exe', [
      'add', WINDOWS_TOAST_REG_KEY,
      '/v', 'DisplayName',
      '/t', 'REG_SZ',
      '/d', WINDOWS_TOAST_DISPLAY_NAME,
      '/f'
    ], {
      encoding: 'utf8',
      timeout: 4000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    return { ok: true, appId: WINDOWS_TOAST_AUMID, regKey: WINDOWS_TOAST_REG_KEY };
  } catch (err) {
    return { ok: false, error: err?.message || String(err), appId: WINDOWS_TOAST_AUMID };
  }
}

function removeWindowsNotificationAppId(options = {}) {
  const platform = options.platform || process.platform;
  if (platform !== 'win32') return { ok: true, skipped: true };
  if (isTestEnvironment() && typeof options._execFileSync !== 'function' && options.bypassTestShortCircuit !== true) {
    return { ok: true, skippedInTest: true };
  }
  const execFn = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
  try {
    execFn('reg.exe', ['delete', WINDOWS_TOAST_REG_KEY, '/f'], {
      encoding: 'utf8',
      timeout: 4000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    return { ok: true, removed: true, regKey: WINDOWS_TOAST_REG_KEY };
  } catch (err) {
    const msg = `${err?.stderr || ''} ${err?.stdout || ''} ${err?.message || ''}`;
    if (/unable to find|找不到|not found|does not exist/i.test(msg)) {
      return { ok: true, removed: false, alreadyAbsent: true };
    }
    return { ok: false, error: err?.message || String(err) };
  }
}

function resolveSelfPluginName(pluginRoot = DEFAULT_SOURCE_ROOT) {
  const rootDir = path.resolve(String(pluginRoot || DEFAULT_SOURCE_ROOT));
  try {
    const manifestPath = fs.existsSync(path.join(rootDir, 'plugin.json'))
      ? path.join(rootDir, 'plugin.json')
      : path.join(rootDir, '..', 'plugin.json');
    if (fs.existsSync(manifestPath)) {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const manifestName = String(parsed?.name || '').trim();
      if (manifestName) return manifestName;
    }
  } catch { }
  const base = path.basename(rootDir);
  if (base === OFFICIAL_PLUGIN_NAME || base === LEGACY_OFFICIAL_PLUGIN_NAME) return base;
  return OFFICIAL_PLUGIN_NAME;
}

function stripJsoncCommentsAndTrailingCommas(raw) {
  const src = String(raw ?? '').replace(/^\uFEFF/, '');
  let noComments = '';
  let inStr = false;
  let esc = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      noComments += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      noComments += ch;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < src.length && src[i] !== '\n') i++;
      if (i < src.length) noComments += '\n';
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const closeIdx = src.indexOf('*/', i + 2);
      if (closeIdx === -1) {
        noComments += src.slice(i);
        break;
      }
      noComments += ' ';
      i = closeIdx + 1;
      continue;
    }
    noComments += ch;
  }

  let out = '';
  inStr = false;
  esc = false;
  for (let i = 0; i < noComments.length; i++) {
    const ch = noComments[i];
    if (inStr) {
      out += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < noComments.length && /\s/.test(noComments[j])) j++;
      if (noComments[j] === '}' || noComments[j] === ']') {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function parseJsoncText(raw) {
  return JSON.parse(stripJsoncCommentsAndTrailingCommas(raw));
}

function readOfficialPluginEnabledState(options = {}) {
  const pluginName = String(options.pluginName || resolveSelfPluginName(options.pluginRoot)).trim() || OFFICIAL_PLUGIN_NAME;
  const configPath = options.configPath
    ? path.resolve(String(options.configPath))
    : (process.env.AG_OFFICIAL_CONFIG_PATH
      ? path.resolve(String(process.env.AG_OFFICIAL_CONFIG_PATH))
      : path.join(options.homeDir || os.homedir(), '.gemini', 'config', 'config.json'));
  try {
    if (!fs.existsSync(configPath)) {
      return {
        ok: true,
        pluginName,
        enabled: true,
        explicit: false,
        exists: false,
        configPath,
        mtimeMs: null
      };
    }
    const st = fs.statSync(configPath);
    const sig = `${st.size}:${Math.floor(Number(st.mtimeMs) || 0)}:${pluginName}`;
    if (!options.bypassCache && _officialPluginStateCache.path === configPath && _officialPluginStateCache.sig === sig && _officialPluginStateCache.value) {
      return { ..._officialPluginStateCache.value };
    }
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = parseJsoncText(raw);
    const pluginsMap = (parsed && typeof parsed === 'object' && parsed.plugins && typeof parsed.plugins === 'object')
      ? parsed.plugins
      : null;
    let effectivePluginName = pluginName;
    let entry = pluginsMap ? pluginsMap[pluginName] : null;
    if ((!entry || typeof entry !== 'object' || typeof entry.enabled !== 'boolean') && !options.pluginName && pluginName === OFFICIAL_PLUGIN_NAME && pluginsMap) {
      const legacyEntry = pluginsMap[LEGACY_OFFICIAL_PLUGIN_NAME];
      if (legacyEntry && typeof legacyEntry === 'object' && typeof legacyEntry.enabled === 'boolean') {
        entry = legacyEntry;
        effectivePluginName = LEGACY_OFFICIAL_PLUGIN_NAME;
      }
    }
    const explicit = Boolean(entry && typeof entry === 'object' && typeof entry.enabled === 'boolean');
    const enabled = explicit ? entry.enabled !== false : true;
    const result = {
      ok: true,
      pluginName: effectivePluginName,
      enabled,
      explicit,
      exists: true,
      configPath,
      mtimeMs: st.mtimeMs
    };
    _officialPluginStateCache = { path: configPath, sig, value: result };
    return { ...result };
  } catch (err) {
    return {
      ok: true,
      pluginName,
      enabled: true,
      explicit: false,
      exists: fs.existsSync(configPath),
      configPath,
      mtimeMs: null,
      readError: err?.message || 'parse_error'
    };
  }
}

const NATIVE_PLUGIN_MARKER_NAME = '.context-meter-native-plugin.json';

function readActiveDesktopAsarInstallation(stateDir, platform = process.platform) {
  if (platform === 'darwin') {
    return { active: false, asarPath: null, manifest: null };
  }
  const resolvedStateDir = stateDir ? path.resolve(String(stateDir)) : getStateDir();
  const manifestPath = path.join(resolvedStateDir, 'installation.json');
  try {
    if (!fs.existsSync(manifestPath)) {
      return { active: false, asarPath: null, manifest: null };
    }
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || parsed.uninstalled === true) {
      return { active: false, asarPath: null, manifest: null };
    }
    const rawInstalled = typeof parsed.installed === 'string' ? parsed.installed.trim() : '';
    if (!rawInstalled) {
      return { active: false, asarPath: null, manifest: null };
    }
    const asarPath = path.resolve(rawInstalled);
    const rawFs = getRawFs();
    if (!rawFs.existsSync(asarPath) && !rawFs.existsSync(path.dirname(asarPath))) {
      return { active: false, asarPath: null, manifest: null };
    }
    return { active: true, asarPath, manifest: parsed };
  } catch {
    return { active: false, asarPath: null, manifest: null };
  }
}

function readSidecarLeaseDiagnostics(stateDir) {
  const leasePath = path.join(stateDir, '.sidecar-lease.json');
  try {
    if (!fs.existsSync(leasePath)) {
      return { sidecarLeaseAlive: false, sidecarPid: null, sidecarVersion: null };
    }
    const parsed = JSON.parse(fs.readFileSync(leasePath, 'utf8'));
    const pid = Number(parsed?.pid || 0);
    const validPid = Number.isInteger(pid) && pid > 0 ? pid : null;
    const alive = Boolean(validPid && isPidAlive(validPid));
    const version = typeof parsed?.version === 'string' && parsed.version.trim()
      ? parsed.version.trim()
      : null;
    return {
      sidecarLeaseAlive: alive,
      sidecarPid: validPid,
      sidecarVersion: version
    };
  } catch {
    return { sidecarLeaseAlive: false, sidecarPid: null, sidecarVersion: null };
  }
}

function isNativePluginModeActive(options = {}) {
  if (typeof options.isNativePlugin === 'boolean') {
    return options.isNativePlugin;
  }
  const shouldProbeDisk = Boolean(
    options.pluginDir
    || options.detectNativePlugin === true
  );
  if (!shouldProbeDisk) return false;
  const homeDir = options.homeDir || os.homedir();
  const candidates = options.pluginDir
    ? [path.resolve(String(options.pluginDir))]
    : [
      path.join(homeDir, '.gemini', 'config', 'plugins', OFFICIAL_PLUGIN_NAME),
      path.join(homeDir, '.gemini', 'config', 'plugins', LEGACY_OFFICIAL_PLUGIN_NAME)
    ];
  for (const dir of candidates) {
    try {
      const markerPath = path.join(dir, NATIVE_PLUGIN_MARKER_NAME);
      const sidecarMain = path.join(dir, 'sidecars', 'panel', 'main.mjs');
      if (!fs.existsSync(markerPath) || !fs.existsSync(sidecarMain)) continue;
      const pState = readOfficialPluginEnabledState({
        homeDir,
        configPath: options.configPath,
        pluginName: path.basename(dir)
      });
      if (pState.enabled !== false) {
        return true;
      }
    } catch {}
  }
  return false;
}

function syncGuardStateAfterInstall(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const targetPath = options.targetPath || options.asarPath ? path.resolve(String(options.targetPath || options.asarPath)) : null;
  const targetKey = options.targetKey || (targetPath ? computeAsarTargetKey(targetPath) : 'default');
  if (!targetKey) return { ok: false, skipped: true, reason: 'missing_target_key' };
  const paths = getTargetGuardPaths(stateDir, targetKey);
  const cfg = loadModulesConfig({ stateDir });
  const hasGuardHistory = Boolean(
    cfg?.modules?.hostGuard?.enabled === true
    || fs.existsSync(paths.statePath)
    || fs.existsSync(paths.lockPath)
  );
  if (!hasGuardHistory && options.force !== true) {
    return { ok: true, skipped: true, reason: 'guard_not_present', targetKey };
  }
  const asarSha256 = options.asarSha256 || options.patchedSha256 || null;
  let syncedSize = null;
  let syncedMtimeMs = null;
  if (targetPath && asarSha256) {
    try {
      const st = getRawFs().statSync(targetPath);
      syncedSize = st.size;
      syncedMtimeMs = st.mtimeMs;
    } catch {}
  }
  const nowIso = new Date().toISOString();
  const prevLock = readTargetGuardLock(stateDir, targetKey);
  const nextState = writeTargetGuardState(stateDir, targetKey, {
    targetPath,
    hostVersion: options.hostVersion || null,
    meterVersion: options.meterVersion || PROJECT_VERSION,
    diskRendererBuildId: options.diskRendererBuildId || null,
    asarSha256,
    asarSize: syncedSize,
    asarMtimeMs: syncedMtimeMs,
    lastProcessedSha: asarSha256 || undefined,
    lastProcessedStatus: 'healthy',
    status: 'healthy',
    waitingReason: null,
    lastError: null,
    lastInstalledAt: nowIso,
    ...(prevLock && isPidAlive(prevLock.pid) ? { daemonPid: prevLock.pid } : {})
  });
  appendGuardDiagnosticLog(stateDir, {
    event: 'install_synced_guard_state',
    targetKey,
    hostVersion: options.hostVersion || null,
    status: 'healthy',
    action: 'sync_after_install',
    asarSha256Prefix: asarSha256 || '',
    detail: `meterVersion=${options.meterVersion || PROJECT_VERSION}, renderer=${options.diskRendererBuildId || 'none'}`
  });
  return { ok: true, synced: true, targetKey, state: nextState };
}

function readFallbackWatchPid(stateDir) {
  try {
    const pidPath = path.join(stateDir, 'watch.pid');
    if (!fs.existsSync(pidPath)) return null;
    const raw = fs.readFileSync(pidPath, 'utf8').trim();
    if (!raw) return null;
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw);
      const n = Number(parsed?.pid);
      return Number.isInteger(n) && n > 0 ? n : null;
    }
    const n = parseInt(raw, 10);
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

async function stopPidGracefully(pid, graceMs = 2000) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0 || n === process.pid || !isPidAlive(n)) return false;
  try { process.kill(n, 'SIGTERM'); } catch { return false; }
  const deadline = Date.now() + graceMs;
  while (Date.now() < deadline) {
    if (!isPidAlive(n)) return true;
    await new Promise(r => setTimeout(r, 50));
  }
  if (isPidAlive(n)) {
    try { process.kill(n, 'SIGKILL'); } catch {}
  }
  return true;
}

function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

function sleepGuardSyncMs(ms) {
  const waitMs = Math.max(1, Math.round(Number(ms) || 1));
  try {
    if (typeof SharedArrayBuffer === 'function' && typeof Atomics === 'object' && typeof Atomics.wait === 'function') {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs);
      return;
    }
  } catch { }
  const end = Date.now() + waitMs;
  while (Date.now() < end) { }
}

function atomicWriteTextFileSync(targetPath, content, options = {}) {
  const fsImpl = (options && options.fs) ? options.fs : fs;
  const resolved = path.resolve(String(targetPath));
  const dir = path.dirname(resolved);
  fsImpl.mkdirSync(dir, { recursive: true });
  const baseName = path.basename(resolved);
  const rand = crypto.randomBytes(6).toString('hex');
  const tmpPath = path.join(dir, `.${baseName}.${process.pid}.${Date.now()}.${rand}.tmp`);
  try {
    fsImpl.writeFileSync(tmpPath, content, options.encoding || 'utf8');
    renameFileWithTransientRetrySync(fsImpl, tmpPath, resolved, options);
    return { ok: true, path: resolved, tmpPath };
  } catch (err) {
    unlinkTempWithDeferredRetry(fsImpl, tmpPath);
    throw err;
  }
}

function atomicWriteJsonFileSync(targetPath, data, options = {}) {
  const fsImpl = (options && options.fs) ? options.fs : fs;
  const resolved = path.resolve(String(targetPath));
  const dir = path.dirname(resolved);
  fsImpl.mkdirSync(dir, { recursive: true });
  const baseName = path.basename(resolved);
  const rand = crypto.randomBytes(6).toString('hex');
  const tmpPath = path.join(dir, `.${baseName}.${process.pid}.${Date.now()}.${rand}.tmp`);
  const serialized = JSON.stringify(data, null, 2) + '\n';
  try {
    fsImpl.writeFileSync(tmpPath, serialized, 'utf8');
    const written = fsImpl.readFileSync(tmpPath, 'utf8');
    JSON.parse(written);
    renameFileWithTransientRetrySync(fsImpl, tmpPath, resolved, options);
    return { ok: true, path: resolved, tmpPath };
  } catch (err) {
    unlinkTempWithDeferredRetry(fsImpl, tmpPath);
    throw err;
  }
}

function redactDiagnosticText(value) {
  let str = String(value ?? '');
  str = str.replace(/(authorization|bearer|token|cookie|password|secret)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]');
  str = str.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]');
  return str;
}

function getGuardLogPath(stateDir = null) {
  const dir = stateDir ? path.resolve(String(stateDir)) : getStateDir();
  return path.join(dir, 'host-guard.log');
}

function getGuardIndexPath(stateDir = null) {
  const dir = stateDir ? path.resolve(String(stateDir)) : getStateDir();
  return path.join(dir, 'host-guard-state.json');
}

function getTargetGuardPaths(stateDir = null, targetKey = 'default') {
  const dir = stateDir ? path.resolve(String(stateDir)) : getStateDir();
  const safeKey = String(targetKey || 'default').replace(/[^a-zA-Z0-9_-]/g, '_') || 'default';
  const targetDir = path.join(dir, 'targets', safeKey);
  return {
    stateDir: dir,
    targetKey: safeKey,
    targetDir,
    lockPath: path.join(targetDir, 'guard.lock'),
    statePath: path.join(targetDir, 'guard-state.json'),
    indexPath: getGuardIndexPath(dir),
    logPath: getGuardLogPath(dir),
    vbsLauncherPath: path.join(dir, WINDOWS_SILENT_LAUNCHER_NAME)
  };
}

function appendGuardDiagnosticLog(stateDir, entry = {}, options = {}) {
  try {
    const logPath = getGuardLogPath(stateDir);
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    const maxBytes = (options && Number.isFinite(Number(options.maxLogBytes)) && Number(options.maxLogBytes) > 0)
      ? Number(options.maxLogBytes)
      : MAX_GUARD_LOG_BYTES;
    const sanitized = {
      ts: new Date().toISOString(),
      pid: process.pid,
      event: String(entry.event || 'info'),
      ...(entry.targetKey ? { targetKey: String(entry.targetKey) } : {}),
      ...(entry.hostVersion ? { hostVersion: String(entry.hostVersion) } : {}),
      ...(entry.status ? { status: String(entry.status) } : {}),
      ...(entry.reason ? { reason: redactDiagnosticText(entry.reason) } : {}),
      ...(entry.action ? { action: String(entry.action) } : {}),
      ...(entry.durationMs !== undefined ? { durationMs: Number(entry.durationMs) } : {}),
      ...(entry.asarSha256Prefix ? { asarSha256Prefix: String(entry.asarSha256Prefix).slice(0, 16) } : {}),
      ...(entry.detail ? { detail: redactDiagnosticText(entry.detail) } : {})
    };
    const serializedLine = JSON.stringify(sanitized) + '\n';
    if (fs.existsSync(logPath)) {
      const st = fs.statSync(logPath);
      if (st.size > maxBytes) {
        let logLock = null;
        try {
          logLock = acquireFileLock(logPath, 2000, { emptyGraceMs: 1500, maxStaleMs: 30000 });
          if (fs.existsSync(logPath) && fs.statSync(logPath).size > maxBytes) {
            const raw = fs.readFileSync(logPath, 'utf8');
            const keptLines = raw.split(/\r?\n/).filter(Boolean).slice(-200);
            const nextContent = keptLines.join('\n') + (keptLines.length ? '\n' : '') + serializedLine;
            atomicWriteTextFileSync(logPath, nextContent, { encoding: 'utf8', fs: options._fs });
            return logPath;
          }
        } finally {
          if (logLock) logLock.release();
        }
      }
    }
    fs.appendFileSync(logPath, serializedLine, 'utf8');
    return logPath;
  } catch {
    return null;
  }
}

function readTargetGuardState(stateDir, targetKey = 'default') {
  const paths = getTargetGuardPaths(stateDir, targetKey);
  try {
    if (fs.existsSync(paths.statePath)) {
      const parsed = JSON.parse(fs.readFileSync(paths.statePath, 'utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {}
  return null;
}

function writeTargetGuardState(stateDir, targetKey, patch = {}, options = {}) {
  const paths = getTargetGuardPaths(stateDir, targetKey);
  fs.mkdirSync(paths.targetDir, { recursive: true });
  const writeOpts = options && options._fs ? { fs: options._fs } : {};
  let next = null;
  let stateLock = null;
  try {
    stateLock = acquireFileLock(paths.statePath, DEFAULT_GUARD_INDEX_LOCK_TIMEOUT_MS, {
      emptyGraceMs: 1500,
      maxStaleMs: 30000
    });
    const prev = readTargetGuardState(stateDir, targetKey) || {};
    next = {
      ...prev,
      ...patch,
      targetKey: paths.targetKey,
      updatedAt: new Date().toISOString()
    };
    atomicWriteJsonFileSync(paths.statePath, next, writeOpts);
  } finally {
    if (stateLock) stateLock.release();
  }

  let indexLock = null;
  try {
    indexLock = acquireFileLock(paths.indexPath, DEFAULT_GUARD_INDEX_LOCK_TIMEOUT_MS, {
      emptyGraceMs: 1500,
      maxStaleMs: 30000
    });
    let idx = { targets: {} };
    if (fs.existsSync(paths.indexPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(paths.indexPath, 'utf8'));
        if (raw && typeof raw === 'object') {
          idx = { ...raw, targets: (raw.targets && typeof raw.targets === 'object') ? { ...raw.targets } : {} };
        }
      } catch {}
    }
    idx.lastTargetKey = paths.targetKey;
    idx.updatedAt = next.updatedAt;
    idx.targets[paths.targetKey] = {
      targetKey: paths.targetKey,
      targetPath: next.targetPath || null,
      targetSource: next.targetSource || null,
      status: next.status || 'idle',
      waitingReason: next.waitingReason || null,
      hostVersion: next.hostVersion || null,
      daemonPid: next.daemonPid || null,
      lastRecovery: next.lastRecovery || null,
      updatedAt: next.updatedAt
    };
    atomicWriteJsonFileSync(paths.indexPath, idx, writeOpts);
  } catch {} finally {
    if (indexLock) indexLock.release();
  }

  return next;
}

function hasAutoRestartedForVersion(stateDir, targetKey, hostVersion, shaKey) {
  const persisted = readTargetGuardState(stateDir, targetKey) || {};
  const versions = Array.isArray(persisted.autoRestartedVersions) ? persisted.autoRestartedVersions : [];
  const shas = Array.isArray(persisted.autoRestartedShas) ? persisted.autoRestartedShas : [];
  if (hostVersion && versions.includes(String(hostVersion))) return true;
  if (shaKey && shas.includes(String(shaKey))) return true;
  return false;
}

function markAutoRestartedForVersion(stateDir, targetKey, hostVersion, shaKey) {
  const persisted = readTargetGuardState(stateDir, targetKey) || {};
  const versions = Array.isArray(persisted.autoRestartedVersions) ? [...persisted.autoRestartedVersions] : [];
  const shas = Array.isArray(persisted.autoRestartedShas) ? [...persisted.autoRestartedShas] : [];
  if (hostVersion && !versions.includes(String(hostVersion))) {
    versions.push(String(hostVersion));
  }
  if (shaKey && !shas.includes(String(shaKey))) {
    shas.push(String(shaKey));
  }
  return writeTargetGuardState(stateDir, targetKey, {
    autoRestartedVersions: versions.slice(-20),
    autoRestartedShas: shas.slice(-20),
    lastAutoRestartAt: new Date().toISOString()
  });
}

function readTargetGuardLock(stateDir, targetKey = 'default') {
  const paths = getTargetGuardPaths(stateDir, targetKey);
  try {
    if (!fs.existsSync(paths.lockPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(paths.lockPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    const pid = Number(parsed.pid);
    if (!Number.isInteger(pid) || pid <= 0) return null;
    return {
      ...parsed,
      pid,
      instanceToken: typeof parsed.instanceToken === 'string' && parsed.instanceToken.trim()
        ? parsed.instanceToken.trim()
        : null
    };
  } catch {
    return null;
  }
}

function unlinkGuardLockIfUnchanged(lockPath, prevStat) {
  try {
    const curStat = fs.lstatSync(lockPath);
    if (
      !curStat.isFile()
      || curStat.nlink !== 1
      || curStat.dev !== prevStat.dev
      || curStat.ino !== prevStat.ino
      || curStat.ctimeMs !== prevStat.ctimeMs
      || curStat.size !== prevStat.size
    ) {
      return false;
    }
    fs.unlinkSync(lockPath);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'ENOENT');
  }
}

function acquireTargetGuardLock(stateDir, targetKey, info = {}, options = {}) {
  const paths = getTargetGuardPaths(stateDir, targetKey);
  fs.mkdirSync(paths.targetDir, { recursive: true });
  let defaultRepo = null;
  try { defaultRepo = require('./meter-collector').OFFICIAL_REPO || null; } catch {}
  const ownerPid = Number(info.pid || process.pid);
  const explicitToken = typeof info.instanceToken === 'string' && info.instanceToken.trim()
    ? info.instanceToken.trim()
    : null;
  const generatedToken = explicitToken || `${ownerPid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const pidAliveFn = typeof options._isPidAlive === 'function' ? options._isPidAlive : isPidAlive;
  const nowFn = typeof options._now === 'function' ? options._now : () => Date.now();
  const emptyGraceMs = (options && Number.isFinite(Number(options.emptyGraceMs)) && Number(options.emptyGraceMs) >= 0)
    ? Number(options.emptyGraceMs)
    : DEFAULT_GUARD_LOCK_EMPTY_GRACE_MS;
  const maxAttempts = 6;

  const buildPayload = (token, startedAt) => ({
    pid: ownerPid,
    instanceToken: token,
    targetKey: paths.targetKey,
    targetPath: info.targetPath ? path.resolve(String(info.targetPath)) : null,
    mode: info.mode || 'persistent',
    script: info.script || null,
    version: info.version || PROJECT_VERSION,
    repo: info.repo !== undefined ? info.repo : defaultRepo,
    buildId: info.buildId || null,
    startedAt: startedAt || info.startedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const payload = buildPayload(generatedToken, info.startedAt);
    const serialized = JSON.stringify(payload, null, 2) + '\n';
    try {
      const fd = fs.openSync(paths.lockPath, 'wx');
      try {
        fs.writeSync(fd, serialized, 0, 'utf8');
      } catch (writeErr) {
        try { fs.closeSync(fd); } catch {}
        try { fs.unlinkSync(paths.lockPath); } catch {}
        throw writeErr;
      }
      fs.closeSync(fd);
      return {
        ...payload,
        acquired: true,
        alreadyRunning: false,
        lockPath: paths.lockPath,
        release: () => releaseTargetGuardLock(stateDir, targetKey, ownerPid, payload.instanceToken)
      };
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err;
    }

    let existingStat = null;
    try {
      existingStat = fs.lstatSync(paths.lockPath);
    } catch (statErr) {
      if (statErr && statErr.code === 'ENOENT') continue;
      throw statErr;
    }

    const existing = readTargetGuardLock(stateDir, targetKey);
    const isSameOwner = Boolean(
      existing
      && existing.pid === ownerPid
      && (!existing.instanceToken || !explicitToken || existing.instanceToken === explicitToken)
    );
    if (isSameOwner) {
      const activeToken = explicitToken || existing.instanceToken || generatedToken;
      const refreshedPayload = buildPayload(activeToken, existing.startedAt || info.startedAt);
      atomicWriteJsonFileSync(paths.lockPath, refreshedPayload, options && options._fs ? { fs: options._fs } : {});
      return {
        ...refreshedPayload,
        acquired: true,
        refreshed: true,
        alreadyRunning: false,
        lockPath: paths.lockPath,
        release: () => releaseTargetGuardLock(stateDir, targetKey, ownerPid, activeToken)
      };
    }

    if (existing && existing.pid && pidAliveFn(existing.pid)) {
      if (options.force === true) {
        unlinkGuardLockIfUnchanged(paths.lockPath, existingStat);
        continue;
      }
      return {
        acquired: false,
        alreadyRunning: true,
        pid: existing.pid,
        instanceToken: existing.instanceToken || null,
        holder: existing,
        targetKey: paths.targetKey,
        lockPath: paths.lockPath
      };
    }

    if (existing && existing.pid && !pidAliveFn(existing.pid)) {
      unlinkGuardLockIfUnchanged(paths.lockPath, existingStat);
      continue;
    }

    const lockAgeMs = Math.max(0, Number(nowFn()) - (Number(existingStat.mtimeMs) || Number(existingStat.ctimeMs) || 0));
    if (lockAgeMs >= emptyGraceMs) {
      unlinkGuardLockIfUnchanged(paths.lockPath, existingStat);
      continue;
    }

    sleepGuardSyncMs(25);
  }

  const latest = readTargetGuardLock(stateDir, targetKey);
  return {
    acquired: false,
    alreadyRunning: true,
    pending: !latest,
    pid: latest?.pid || null,
    instanceToken: latest?.instanceToken || null,
    holder: latest || null,
    targetKey: paths.targetKey,
    lockPath: paths.lockPath
  };
}

function writeTargetGuardLock(stateDir, targetKey, info = {}, options = {}) {
  return acquireTargetGuardLock(stateDir, targetKey, info, options);
}

function releaseTargetGuardLock(stateDir, targetKey, expectedPid = process.pid, expectedToken = null) {
  const paths = getTargetGuardPaths(stateDir, targetKey);
  try {
    if (!fs.existsSync(paths.lockPath)) return false;
    const prevStat = fs.lstatSync(paths.lockPath);
    const cur = readTargetGuardLock(stateDir, targetKey);
    if (!cur || cur.pid !== Number(expectedPid)) return false;
    if (expectedToken && cur.instanceToken && cur.instanceToken !== String(expectedToken)) return false;
    return unlinkGuardLockIfUnchanged(paths.lockPath, prevStat);
  } catch {}
  return false;
}

function ensureStableGuardRuntime(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  let sourceDir = options.sourceDir ? path.resolve(String(options.sourceDir)) : DEFAULT_SOURCE_ROOT;
  if (!fs.existsSync(path.join(sourceDir, 'cli.js')) && fs.existsSync(path.join(sourceDir, '..', 'cli.js'))) {
    sourceDir = path.resolve(sourceDir, '..');
  }
  if (!hasLiveHostAsset(sourceDir)) {
    try {
      const mp = path.join(stateDir, 'installation.json');
      if (fs.existsSync(mp)) {
        const m = JSON.parse(fs.readFileSync(mp, 'utf8'));
        if (m && typeof m.installerDir === 'string' && hasLiveHostAsset(m.installerDir)) {
          sourceDir = path.resolve(m.installerDir);
        }
      }
    } catch {}
  }
  const runtimeDir = path.join(stateDir, 'live-runtime');
  const stableCliPath = path.join(runtimeDir, 'cli.js');
  let synced = false;
  if (!(options.skipSync === true && fs.existsSync(stableCliPath))) {
    try {
      const { syncLiveRuntimeBundle } = require('./meter-collector');
      const outDir = syncLiveRuntimeBundle(sourceDir, { version: options.version || PROJECT_VERSION, stateDir });
      if (outDir && fs.existsSync(path.join(outDir, 'cli.js'))) {
        synced = true;
      }
    } catch {}
  }
  const cliPath = fs.existsSync(stableCliPath)
    ? stableCliPath
    : path.join(sourceDir, 'cli.js');
  return {
    stateDir,
    runtimeDir,
    cliPath: path.resolve(cliPath),
    isStableRuntime: fs.existsSync(stableCliPath),
    synced
  };
}

function escapeVbsString(value) {
  return String(value ?? '').replace(/"/g, '""');
}

function buildVbsStringExpr(value) {
  const s = String(value ?? '');
  if (!/[^\x20-\x7e]/.test(s)) {
    return `"${escapeVbsString(s)}"`;
  }
  const parts = [];
  let asciiBuf = '';
  const flushAscii = () => {
    if (asciiBuf) {
      parts.push(`"${escapeVbsString(asciiBuf)}"`);
      asciiBuf = '';
    }
  };
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e) {
      asciiBuf += s[i];
    } else {
      flushAscii();
      parts.push(`ChrW(${code})`);
    }
  }
  flushAscii();
  return parts.length ? parts.join(' & ') : '""';
}

function quoteWinCmdArg(value) {
  const s = String(value ?? '');
  return /[\s"]/u.test(s)
    ? `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`
    : s;
}

function quoteWinPathArg(value) {
  const cleaned = String(value ?? '').trim().replace(/^"+|"+$/g, '');
  const escaped = cleaned
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\+)$/, '$1$1');
  return `"${escaped}"`;
}

function getPrivateGuardNodePath(stateDir, platform = process.platform) {
  const dir = stateDir ? path.resolve(String(stateDir)) : getStateDir();
  return path.join(dir, 'runtime', platform === 'win32' ? 'node.exe' : 'node');
}

function ensureStableGuardNodePath(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const platform = options.platform || process.platform;
  const hostInstallDir = options.targetPath ? path.resolve(String(options.targetPath), '..', '..') : options.hostInstallDir;
  const privateDir = path.join(stateDir, 'runtime');
  const privateNodePath = getPrivateGuardNodePath(stateDir, platform);
  const existsFn = typeof options._existsSync === 'function' ? options._existsSync : fs.existsSync;

  const checkOpts = {
    platform,
    env: options.env,
    homeDir: options.homeDir,
    hostInstallDir,
    allowedPrivateDir: privateDir,
    _existsSync: options._existsSync,
    _execPath: options._execPath,
    _isElectron: options._isElectron,
    _probeNodeVersion: options._probeNodeVersion,
    _execFileSync: options._execFileSync
  };

  if (options.nodePath) {
    const explicit = String(options.nodePath);
    if (!isElectronExecutable(explicit) && !isVolatileOrThirdPartyCacheNodePath(explicit, checkOpts)) {
      return { nodePath: explicit, source: 'explicit', copied: false };
    }
  }

  const systemNode = findStandaloneNodePath({ ...checkOpts, allowVolatileCache: false });
  if (systemNode) {
    return { nodePath: systemNode, source: 'system_standalone', copied: false };
  }

  const copySource = (() => {
    if (options.nodePath && !isElectronExecutable(options.nodePath) && existsFn(options.nodePath)) {
      return String(options.nodePath);
    }
    return findStandaloneNodePath({ ...checkOpts, allowVolatileCache: true });
  })();

  if (copySource && fs.existsSync(copySource)) {
    try {
      fs.mkdirSync(privateDir, { recursive: true });
      const srcStat = fs.statSync(copySource);
      let needCopy = true;
      if (fs.existsSync(privateNodePath)) {
        try {
          const dstStat = fs.statSync(privateNodePath);
          if (dstStat.size === srcStat.size && dstStat.size > 0 && isUsableNodeBinary(privateNodePath, checkOpts)) {
            needCopy = false;
          }
        } catch {}
      }
      if (needCopy) {
        const tmpCopy = path.join(privateDir, `.node.${process.pid}.${Date.now()}.tmp`);
        try {
          fs.copyFileSync(copySource, tmpCopy);
          if (platform !== 'win32') {
            try { fs.chmodSync(tmpCopy, 0o755); } catch {}
          }
          try {
            fs.renameSync(tmpCopy, privateNodePath);
          } catch (renameErr) {
            if (fs.existsSync(privateNodePath)) {
              try { fs.unlinkSync(tmpCopy); } catch {}
            } else {
              throw renameErr;
            }
          }
        } catch (copyErr) {
          try { if (fs.existsSync(tmpCopy)) fs.unlinkSync(tmpCopy); } catch {}
          throw copyErr;
        }
      }
      if (fs.existsSync(privateNodePath)) {
        safeWriteJsonSync(path.join(privateDir, 'node-runtime-meta.json'), {
          copiedAt: new Date().toISOString(),
          size: srcStat.size,
          sourceBasename: path.basename(copySource),
          nodePath: privateNodePath
        });
        return { nodePath: privateNodePath, source: 'private_runtime_copy', copied: needCopy };
      }
    } catch {}
  }

  if (existsFn(privateNodePath) && isUsableNodeBinary(privateNodePath, checkOpts)) {
    return { nodePath: privateNodePath, source: 'private_runtime_existing', copied: false };
  }

  const fallback = resolveNodePath(options.nodePath, checkOpts);
  return { nodePath: fallback, source: 'fallback', copied: false };
}

function decodeVbsStringExpr(expr) {
  if (!expr || typeof expr !== 'string') return '';
  const tokens = expr.split(/\s+&\s+/);
  let out = '';
  for (const rawTok of tokens) {
    const tok = rawTok.trim();
    const mChrw = tok.match(/^ChrW\((\d+)\)$/i);
    if (mChrw) {
      out += String.fromCharCode(Number(mChrw[1]));
      continue;
    }
    const mChr = tok.match(/^Chr\((\d+)\)$/i);
    if (mChr) {
      out += String.fromCharCode(Number(mChr[1]));
      continue;
    }
    if (tok.startsWith('"') && tok.endsWith('"') && tok.length >= 2) {
      out += tok.slice(1, -1).replace(/""/g, '"');
    } else {
      out += tok;
    }
  }
  return out;
}

function parseWinCmdTokens(cmdLine) {
  const tokens = [];
  let i = 0;
  const s = String(cmdLine || '').trim();
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;
    if (s[i] === '"') {
      i++;
      let buf = '';
      while (i < s.length) {
        if (s[i] === '\\') {
          let bsCount = 0;
          while (i < s.length && s[i] === '\\') {
            bsCount++;
            i++;
          }
          if (i < s.length && s[i] === '"') {
            buf += '\\'.repeat(Math.floor(bsCount / 2));
            if (bsCount % 2 === 1) {
              buf += '"';
              i++;
            } else {
              i++;
              break;
            }
          } else {
            buf += '\\'.repeat(bsCount);
          }
        } else if (s[i] === '"') {
          i++;
          break;
        } else {
          buf += s[i++];
        }
      }
      tokens.push({ value: buf, quoted: true });
    } else {
      let buf = '';
      while (i < s.length && !/\s/.test(s[i])) buf += s[i++];
      tokens.push({ value: buf, quoted: false });
    }
  }
  return tokens;
}

function inspectWindowsSilentLauncher(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const vbsPath = path.join(stateDir, WINDOWS_SILENT_LAUNCHER_NAME);
  if (!fs.existsSync(vbsPath)) {
    return {
      exists: false,
      vbsPath,
      cmdLine: null,
      nodePath: null,
      nodeExists: false,
      nodeIsVolatile: false,
      cliPath: null,
      cliExists: false,
      hasProperQuotes: false
    };
  }
  try {
    const raw = fs.readFileSync(vbsPath, 'utf8');
    const m = raw.match(/^\s*cmd\s*=\s*(.+)$/m);
    const cmdLine = m ? decodeVbsStringExpr(m[1].trim()) : '';
    const tokens = parseWinCmdTokens(cmdLine);
    const nodeTok = tokens[0] || null;
    const cliTok = tokens[1] || null;
    const nodePath = nodeTok ? nodeTok.value : null;
    const cliPath = cliTok ? cliTok.value : null;
    const existsFn = typeof options._existsSync === 'function' ? options._existsSync : fs.existsSync;
    const privateDir = path.join(stateDir, 'runtime');
    const hostInstallDir = options.targetPath ? path.resolve(String(options.targetPath), '..', '..') : options.hostInstallDir;
    const nodeExists = Boolean(nodePath && existsFn(nodePath));
    const cliExists = Boolean(cliPath && existsFn(cliPath));
    const nodeIsVolatile = Boolean(nodePath && isVolatileOrThirdPartyCacheNodePath(nodePath, {
      allowedPrivateDir: privateDir,
      hostInstallDir
    }));
    let allPathArgsQuoted = Boolean(nodeTok?.quoted && cliTok?.quoted);
    for (let idx = 2; idx < tokens.length; idx++) {
      if ((tokens[idx].value === '--path' || tokens[idx].value === '--state-dir') && tokens[idx + 1]) {
        if (!tokens[idx + 1].quoted) allPathArgsQuoted = false;
      }
    }
    return {
      exists: true,
      vbsPath,
      cmdLine,
      nodePath,
      nodeExists,
      nodeIsVolatile,
      cliPath,
      cliExists,
      hasProperQuotes: allPathArgsQuoted
    };
  } catch (err) {
    return {
      exists: true,
      vbsPath,
      cmdLine: null,
      nodePath: null,
      nodeExists: false,
      nodeIsVolatile: false,
      cliPath: null,
      cliExists: false,
      hasProperQuotes: false,
      error: err?.message || String(err)
    };
  }
}

function ensureWindowsSilentLauncher(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const vbsPath = path.join(stateDir, WINDOWS_SILENT_LAUNCHER_NAME);
  const nodePath = options.nodePath
    ? String(options.nodePath)
    : ensureStableGuardNodePath({ ...options, stateDir, platform: 'win32' }).nodePath;
  const needsElectronRunAsNode = isElectronExecutable(nodePath);
  const cliPath = path.resolve(options.cliPath || path.join(stateDir, 'live-runtime', 'cli.js'));
  const cmdParts = [
    quoteWinPathArg(nodePath),
    quoteWinPathArg(cliPath),
    'watch',
    '--persistent',
    '--no-launch',
    '--silent'
  ];
  if (options.targetPath) cmdParts.push('--path', quoteWinPathArg(path.resolve(String(options.targetPath))));
  if (options.port) cmdParts.push('--port', quoteWinCmdArg(String(options.port)));
  if (options.liveOnly) cmdParts.push('--live-only');
  if (options.stateDir) cmdParts.push('--state-dir', quoteWinPathArg(stateDir));

  const cmdLine = cmdParts.join(' ');
  const vbsLines = [
    '\' Antigravity Context Meter silent host-guard launcher',
    'Option Explicit',
    'Dim shell, cmd',
    'Set shell = CreateObject("WScript.Shell")'
  ];
  if (needsElectronRunAsNode) {
    vbsLines.push('shell.Environment("Process")("ELECTRON_RUN_AS_NODE") = "1"');
  }
  vbsLines.push(
    `cmd = ${buildVbsStringExpr(cmdLine)}`,
    'shell.Run cmd, 0, False',
    'Set shell = Nothing'
  );
  const vbsContent = vbsLines.join('\r\n') + '\r\n';

  atomicWriteTextFileSync(vbsPath, vbsContent, {
    encoding: 'utf8',
    fs: options._fs
  });
  return {
    vbsPath,
    nodePath,
    needsElectronRunAsNode,
    cmdLine,
    runCommand: `wscript.exe //B //NoLogo "${vbsPath}"`
  };
}

function removeWindowsSilentLauncher(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const vbsPath = path.join(stateDir, WINDOWS_SILENT_LAUNCHER_NAME);
  try {
    if (fs.existsSync(vbsPath)) {
      fs.unlinkSync(vbsPath);
      return true;
    }
  } catch {}
  return false;
}

function isDualCoexistGuardedActive(stateDir, platform, guardCfg, isNativePlugin) {
  if (!isNativePlugin || platform === 'darwin') return false;
  const activeAsar = readActiveDesktopAsarInstallation(stateDir, platform);
  if (!activeAsar.active) return false;
  if (!guardCfg || typeof guardCfg !== 'object') return false;
  if (guardCfg.disabledBy === 'user') return false;
  return guardCfg.enabled === true || guardCfg.preference === 'enabled';
}

function resolveNativePluginGuardPolicy(stateDir, platform, guardCfg, options = {}) {
  const isNativePlugin = isNativePluginModeActive(options);
  const dualCoexistGuarded = isDualCoexistGuardedActive(stateDir, platform, guardCfg, isNativePlugin);
  const activeDesktopAsar = isNativePlugin
    ? readActiveDesktopAsarInstallation(stateDir, platform)
    : { active: false, asarPath: null, manifest: null };
  const hasDesktopAsarTarget = Boolean(platform !== 'darwin' && activeDesktopAsar.active);
  return {
    isNativePlugin,
    dualCoexistGuarded,
    activeDesktopAsar,
    hasDesktopAsarTarget,
    managedOnlyByNativePlugin: Boolean(isNativePlugin && !dualCoexistGuarded)
  };
}

function resolveHostGuardPreference(guardCfg, options = {}) {
  const platform = options.platform || process.platform;
  const isNativePlugin = Boolean(options.isNativePlugin);
  const dualCoexistGuarded = Boolean(options.dualCoexistGuarded);
  const defaultEnabled = (!isNativePlugin || dualCoexistGuarded) && (platform === 'win32' || platform === 'linux');

  if (!guardCfg || typeof guardCfg !== 'object') {
    return {
      effectiveEnabled: defaultEnabled,
      preference: 'default',
      disabledBy: null,
      legacyPromptNeeded: false,
      defaultEnabled
    };
  }

  const rawPref = typeof guardCfg.preference === 'string' ? guardCfg.preference.trim() : '';
  const disabledBy = guardCfg.disabledBy === 'user' ? 'user' : null;
  const legacyHandled = guardCfg.legacyPromptHandled === true;

  if (isNativePlugin && !dualCoexistGuarded) {
    return {
      effectiveEnabled: false,
      preference: rawPref || (guardCfg.enabled === false ? 'disabled' : 'default'),
      disabledBy,
      legacyPromptNeeded: false,
      defaultEnabled: false
    };
  }

  if (rawPref === 'disabled' || disabledBy === 'user') {
    return {
      effectiveEnabled: false,
      preference: 'disabled',
      disabledBy: 'user',
      legacyPromptNeeded: false,
      defaultEnabled
    };
  }

  if (rawPref === 'enabled') {
    return {
      effectiveEnabled: true,
      preference: 'enabled',
      disabledBy: null,
      legacyPromptNeeded: false,
      defaultEnabled
    };
  }

  if (rawPref === 'legacy_ambiguous') {
    return {
      effectiveEnabled: false,
      preference: 'legacy_ambiguous',
      disabledBy: null,
      legacyPromptNeeded: defaultEnabled && !legacyHandled,
      defaultEnabled
    };
  }

  if (rawPref === 'default') {
    const effective = guardCfg.enabled === false ? false : defaultEnabled;
    return {
      effectiveEnabled: effective,
      preference: 'default',
      disabledBy: null,
      legacyPromptNeeded: false,
      defaultEnabled
    };
  }

  if (guardCfg.enabled === true) {
    return {
      effectiveEnabled: true,
      preference: 'enabled',
      disabledBy: null,
      legacyPromptNeeded: false,
      defaultEnabled
    };
  }

  if (guardCfg.enabled === false) {
    return {
      effectiveEnabled: false,
      preference: 'legacy_ambiguous',
      disabledBy: null,
      legacyPromptNeeded: defaultEnabled && !legacyHandled,
      defaultEnabled
    };
  }

  return {
    effectiveEnabled: defaultEnabled,
    preference: 'default',
    disabledBy: null,
    legacyPromptNeeded: false,
    defaultEnabled
  };
}

function isTestEnvironment() {
  return process.env.AG_METER_TEST_MODE === '1'
    || process.env.NODE_ENV === 'test'
    || Boolean(process.env.NODE_TEST_CONTEXT);
}

function isWindowsHostInstallerImageName(imageName) {
  const img = String(imageName || '').trim().toLowerCase();
  if (!img) return false;
  return (
    img === 'inno_updater.exe'
    || /^antigravityusersetup.*\.exe$/i.test(img)
    || /^antigravitysetup.*\.exe$/i.test(img)
    || /^antigravity[-_\s]?(x64|arm64|ia32|user[-_\s]?setup|system[-_\s]?setup|setup|installer|updater).*\.exe$/i.test(img)
    || img === 'uninstall antigravity.exe'
    || img === 'old-uninstaller.exe'
    || img === 'au_.exe'
  );
}

async function checkHostInstallerRunning(targetPath, options = {}) {
  if (typeof options._isInstallerRunning === 'function') {
    try {
      const raw = await options._isInstallerRunning(targetPath);
      if (raw && typeof raw === 'object') {
        return {
          running: Boolean(raw.running),
          uncertain: Boolean(raw.uncertain),
          reason: raw.reason || null
        };
      }
      return { running: Boolean(raw), uncertain: false, reason: null };
    } catch (err) {
      return {
        running: true,
        uncertain: true,
        reason: 'installer_check_failed',
        error: err?.message || String(err)
      };
    }
  }
  const platform = options.platform || process.platform;
  if (isTestEnvironment() && options.bypassTestShortCircuit !== true) {
    return { running: false, uncertain: false, reason: null };
  }
  const execFn = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
  if (platform === 'win32') {
    try {
      const out = execFn('tasklist', ['/FO', 'CSV', '/NH'], {
        encoding: 'utf8',
        timeout: 2500,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore']
      });
      const lines = String(out || '').split(/\r?\n/);
      for (const line of lines) {
        const m = line.match(/^"([^"]+)"/);
        if (!m) continue;
        if (isWindowsHostInstallerImageName(m[1])) {
          return { running: true, uncertain: false, reason: 'installer_running' };
        }
      }
      return { running: false, uncertain: false, reason: null };
    } catch (err) {
      return {
        running: true,
        uncertain: true,
        reason: 'installer_check_failed',
        error: err?.message || String(err)
      };
    }
  }
  if (platform === 'linux') {
    try {
      const out = execFn('ps', ['-eo', 'args='], {
        encoding: 'utf8',
        timeout: 2500,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore']
      });
      const matched = /(?:dpkg|apt|rpm|dnf|yum|pacman)[^\n]*antigravity/i.test(String(out || ''));
      return { running: matched, uncertain: false, reason: matched ? 'installer_running' : null };
    } catch (err) {
      return {
        running: true,
        uncertain: true,
        reason: 'installer_check_failed',
        error: err?.message || String(err)
      };
    }
  }
  return { running: false, uncertain: false, reason: null };
}

async function isHostInstallerRunning(targetPath, options = {}) {
  const res = await checkHostInstallerRunning(targetPath, options);
  return Boolean(res.running);
}

function sendSystemNotification(payload = {}, options = {}) {
  const kind = String(payload.kind || 'info').trim();
  const formatted = (!payload.title || !payload.body)
    ? formatGuardNotification(kind, { version: payload.version || '' }, options)
    : { lang: resolveNotificationLanguage(options), title: payload.title, body: payload.body };
  const title = String(payload.title || formatted.title || WINDOWS_TOAST_DISPLAY_NAME).trim();
  const body = String(payload.body || formatted.body || '').trim();
  const record = {
    kind,
    lang: formatted.lang,
    title,
    body,
    at: new Date().toISOString()
  };
  const logFailure = (method, errorMsg) => {
    if (options.stateDir) {
      appendGuardDiagnosticLog(options.stateDir, {
        event: 'notification_failed',
        status: 'notification_failed',
        action: method,
        reason: errorMsg,
        detail: `kind=${kind}, lang=${record.lang}`
      });
    }
  };
  if (typeof options._sendNotification === 'function') {
    try {
      const customRes = options._sendNotification(record);
      const ok = customRes?.ok !== false;
      if (!ok) logFailure('custom', customRes?.error || 'custom_notification_failed');
      return { ok, method: 'custom', ...(ok ? {} : { error: customRes?.error || 'custom_notification_failed' }), record };
    } catch (err) {
      const msg = err?.message || String(err);
      logFailure('custom', msg);
      return { ok: false, method: 'custom', error: msg, record };
    }
  }
  if (isTestEnvironment() && typeof options._execFileSync !== 'function' && options.bypassTestShortCircuit !== true) {
    return { ok: true, method: 'test_noop', record };
  }
  const platform = options.platform || process.platform;
  const execFn = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
  try {
    if (platform === 'win32') {
      ensureWindowsNotificationAppId({
        platform,
        bypassTestShortCircuit: options.bypassTestShortCircuit,
        _execFileSync: options._execFileSync
      });
      const escXml = (s) => String(s ?? '')
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
      const escPsSingle = (s) => String(s || '').replace(/'/g, "''");
      const xmlLiteral = `<toast><visual><binding template="ToastGeneric"><text>${escXml(title)}</text><text>${escXml(body)}</text></binding></visual></toast>`;
      const psScript = [
        "$ErrorActionPreference = 'Stop'",
        '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null',
        '[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null',
        `$xml = '${escPsSingle(xmlLiteral)}'`,
        '$doc = New-Object Windows.Data.Xml.Dom.XmlDocument',
        '$doc.LoadXml($xml)',
        '$toast = New-Object Windows.UI.Notifications.ToastNotification $doc',
        `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${WINDOWS_TOAST_AUMID}').Show($toast)`,
        "Write-Output 'TOAST_SENT_OK'"
      ].join('\n');
      const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
      const sysRoot = process.env.SystemRoot || process.env.SYSTEMROOT || process.env.WINDIR || 'C:\\Windows';
      const sysPs = path.win32.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const psExe = (typeof options._execFileSync !== 'function' && fs.existsSync(sysPs)) ? sysPs : 'powershell.exe';
      const stdout = execFn(psExe, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], {
        encoding: 'utf8',
        timeout: Number(options.timeoutMs || 8000),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      if (!String(stdout || '').includes('TOAST_SENT_OK')) {
        const msg = `unexpected_toast_output: ${String(stdout || '').trim().slice(0, 200)}`;
        logFailure('win32_toast', msg);
        return { ok: false, method: 'win32_toast', error: msg, record };
      }
      return { ok: true, method: 'win32_toast', record };
    }
    if (platform === 'linux') {
      execFn('notify-send', ['-a', WINDOWS_TOAST_DISPLAY_NAME, title, body], {
        encoding: 'utf8',
        timeout: Number(options.timeoutMs || 5000),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      return { ok: true, method: 'notify_send', record };
    }
  } catch (err) {
    const stderr = err?.stderr ? String(err.stderr).trim() : '';
    const msg = stderr ? `${err?.message || 'exec_failed'}: ${stderr.slice(0, 240)}` : (err?.message || String(err));
    logFailure(platform === 'win32' ? 'win32_toast' : 'notify_send', msg);
    return { ok: false, method: platform === 'win32' ? 'win32_toast' : 'notify_send', error: msg, record };
  }
  return { ok: false, method: 'unsupported', error: 'unsupported_platform', record };
}

function statLightSig(filePath) {
  try {
    if (!filePath) return 'none';
    const st = getRawFs().statSync(filePath);
    return `${st.size}:${Math.floor(Number(st.mtimeMs) || 0)}`;
  } catch {
    return 'missing';
  }
}

function createGuardTracker() {
  return {
    lastFileSig: null,
    lastStableSha: null,
    stableCount: 0,
    unreadableRetries: 0,
    hostWasRunning: false,
    pendingDiskRecoveryAfterExit: false,
    pendingDiskPatchUpgrade: false,
    lastProcessedSha: null,
    lastProcessedStatus: null,
    lastNotifiedKey: null,
    lastHealthySig: null,
    lastHealthyStatus: null,
    lastHealthyHostVersion: null,
    lastStateHeartbeatAt: 0
  };
}

async function evaluateGuardTick(ctx = {}) {
  const stateDir = ctx.stateDir ? path.resolve(String(ctx.stateDir)) : getStateDir();
  const platform = ctx.platform || process.platform;
  const customPath = ctx.customPath || null;
  const liveOnly = Boolean(ctx.liveOnly || platform === 'darwin');
  const debounceStableChecks = Math.max(1, Number(ctx.debounceStableChecks ?? 2));
  const maxUnreadableRetries = Math.max(1, Number(ctx.maxUnreadableRetries ?? 3));
  const tracker = ctx.tracker || createGuardTracker();

  const resolveFn = typeof ctx._resolveTarget === 'function'
    ? ctx._resolveTarget
    : () => resolveAsarTarget(customPath, {
      stateDir,
      platform,
      homeDir: ctx.homeDir,
      localAppData: ctx.localAppData,
      programFiles: ctx.programFiles,
      extraCandidates: ctx.extraCandidates,
      env: ctx.env
    });

  const resolved = resolveFn();
  const targetPath = resolved?.asarPath || (customPath ? path.resolve(String(customPath)) : null);
  const targetKey = resolved?.targetKey || (targetPath ? computeAsarTargetKey(targetPath) : 'default');
  const targetSource = resolved?.source || 'not_found';

  if (isNativePluginModeActive(ctx)) {
    const tickCfg = loadModulesConfig({ stateDir, platform });
    const tickDualCoexist = isDualCoexistGuardedActive(stateDir, platform, tickCfg?.modules?.hostGuard, true);
    if (!tickDualCoexist) {
      return {
        ok: true,
        action: 'yield_to_native_plugin',
        status: 'official_plugin_managed',
        waitingReason: 'managed_by_official_plugin',
        nativePluginMode: true,
        targetKey,
        targetPath,
        targetSource
      };
    }
  }

  if (ctx.ignoreGuardLockOwnership !== true) {
    const activeLock = readTargetGuardLock(stateDir, targetKey);
    const pidAliveFn = typeof ctx._isPidAlive === 'function' ? ctx._isPidAlive : isPidAlive;
    const heldByOtherProcess = Boolean(
      activeLock
      && activeLock.pid
      && activeLock.pid !== process.pid
      && pidAliveFn(activeLock.pid)
    );
    const heldByOtherInstance = Boolean(
      activeLock
      && activeLock.pid
      && ctx.instanceToken
      && activeLock.instanceToken
      && activeLock.instanceToken !== String(ctx.instanceToken)
      && pidAliveFn(activeLock.pid)
    );
    if (heldByOtherProcess || heldByOtherInstance) {
      return {
        ok: true,
        action: 'yield_to_active_guard',
        status: 'duplicate_guard_exited',
        waitingReason: 'guard_lock_held_by_active_daemon',
        holderPid: activeLock.pid,
        holderToken: activeLock.instanceToken || null,
        targetKey,
        targetPath,
        targetSource
      };
    }
  }

  const rawFs = getRawFs();
  const statFn = typeof ctx._statFile === 'function'
    ? ctx._statFile
    : (p) => (p && rawFs.existsSync(p) ? rawFs.statSync(p) : null);

  let fileStat = null;
  try {
    fileStat = targetPath ? statFn(targetPath) : null;
  } catch {
    fileStat = null;
  }

  const manifestSig = statLightSig(path.join(stateDir, 'installation.json'));
  const modulesSig = statLightSig(path.join(stateDir, 'modules.json'));
  const runtimeManifestSig = statLightSig(path.join(stateDir, 'live-runtime', '.runtime-manifest.json'));

  if (fileStat) {
    const quickFileSig = `${fileStat.size}:${Math.floor(Number(fileStat.mtimeMs) || 0)}`;
    const idleSig = `${quickFileSig}|${manifestSig}|${modulesSig}|${runtimeManifestSig}`;
    if (
      !ctx.forceRetry
      && !tracker.pendingDiskRecoveryAfterExit
      && !tracker.pendingDiskPatchUpgrade
      && tracker.lastHealthySig === idleSig
      && (tracker.lastHealthyStatus === 'healthy' || tracker.lastHealthyStatus === 'host_closed_by_user')
    ) {
      const heartbeatMs = Number.isFinite(Number(ctx.stateHeartbeatIntervalMs))
        ? Number(ctx.stateHeartbeatIntervalMs)
        : 10 * 60 * 1000;
      if (heartbeatMs > 0 && (Date.now() - Number(tracker.lastStateHeartbeatAt || 0)) >= heartbeatMs) {
        tracker.lastStateHeartbeatAt = Date.now();
        writeTargetGuardState(stateDir, targetKey, {
          targetPath,
          targetSource,
          status: tracker.lastHealthyStatus,
          waitingReason: tracker.lastHealthyStatus === 'host_closed_by_user' ? 'host_closed_stay_closed' : null,
          daemonPid: process.pid
        });
      }
      return {
        ok: true,
        action: 'healthy',
        idleFastPath: true,
        status: tracker.lastHealthyStatus,
        waitingReason: tracker.lastHealthyStatus === 'host_closed_by_user' ? 'host_closed_stay_closed' : null,
        targetKey,
        targetPath,
        targetSource
      };
    }
  }

  const persisted = readTargetGuardState(stateDir, targetKey) || {};
  if (persisted.status === 'official_plugin_managed') {
    const curCfg = loadModulesConfig({ stateDir, platform });
    if (curCfg?.modules?.hostGuard?.enabled === false) {
      return {
        ok: true,
        action: 'yield_to_native_plugin',
        status: 'official_plugin_managed',
        waitingReason: 'managed_by_official_plugin',
        nativePluginMode: true,
        targetKey,
        targetPath,
        targetSource
      };
    }
  }
  if (!tracker.lastProcessedSha && persisted.lastProcessedSha) {
    tracker.lastProcessedSha = persisted.lastProcessedSha;
    tracker.lastProcessedStatus = persisted.lastProcessedStatus || null;
  }

  if (!targetPath || !fileStat) {
    tracker.lastFileSig = null;
    tracker.lastHealthySig = null;
    tracker.lastHealthyStatus = null;
    tracker.stableCount = 0;
    const isTransient = Boolean(persisted.targetPath || customPath || tracker.hostWasRunning);
    const nextStatus = isTransient ? 'waiting_host_update_stable' : 'host_missing';
    const waitingReason = isTransient ? 'target_temporarily_missing' : (resolved?.error || 'host_missing');
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      status: nextStatus,
      waitingReason,
      daemonPid: process.pid
    });
    return {
      ok: true,
      action: isTransient ? 'wait_update_stable' : 'host_missing',
      status: nextStatus,
      waitingReason,
      targetKey,
      targetPath,
      targetSource
    };
  }

  const fileSig = `${fileStat.size}:${Math.floor(Number(fileStat.mtimeMs) || 0)}`;
  const currentIdleSig = `${fileSig}|${manifestSig}|${modulesSig}|${runtimeManifestSig}`;

  const installerCheck = await checkHostInstallerRunning(targetPath, {
    platform,
    _isInstallerRunning: ctx._isInstallerRunning,
    _execFileSync: ctx._execFileSync
  });
  if (installerCheck.running) {
    tracker.lastFileSig = fileSig;
    tracker.lastStableSha = null;
    tracker.lastHealthySig = null;
    tracker.lastHealthyStatus = null;
    tracker.stableCount = 0;
    const waitReason = installerCheck.uncertain ? 'installer_check_uncertain' : 'installer_running';
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      status: 'waiting_host_update_stable',
      waitingReason: waitReason,
      asarSha256: null,
      asarSize: fileStat.size,
      asarMtimeMs: fileStat.mtimeMs,
      daemonPid: process.pid
    });
    return {
      ok: true,
      action: 'wait_installer_exit',
      status: 'waiting_host_update_stable',
      waitingReason: waitReason,
      targetKey,
      targetPath,
      targetSource
    };
  }

  let sampledContentSha = null;
  if (!liveOnly && debounceStableChecks > 1) {
    try {
      sampledContentSha = sha256File(targetPath, rawFs);
    } catch {
      sampledContentSha = null;
    }
  }

  const contentChanged = Boolean(sampledContentSha && tracker.lastStableSha && tracker.lastStableSha !== sampledContentSha);
  if (tracker.lastFileSig !== fileSig || contentChanged) {
    tracker.lastFileSig = fileSig;
    tracker.lastStableSha = sampledContentSha;
    tracker.stableCount = 1;
    tracker.unreadableRetries = 0;
    if (debounceStableChecks > 1) {
      writeTargetGuardState(stateDir, targetKey, {
        targetPath,
        targetSource,
        status: 'waiting_host_update_stable',
        waitingReason: 'file_write_stabilizing',
        asarSha256: null,
        asarSize: fileStat.size,
        asarMtimeMs: fileStat.mtimeMs,
        daemonPid: process.pid
      });
      return {
        ok: true,
        action: 'wait_debounce',
        status: 'waiting_host_update_stable',
        waitingReason: 'file_write_stabilizing',
        targetKey,
        targetPath,
        targetSource
      };
    }
  } else {
    if (sampledContentSha && !tracker.lastStableSha) {
      tracker.lastStableSha = sampledContentSha;
    }
    tracker.stableCount += 1;
    if (tracker.stableCount < debounceStableChecks) {
      return {
        ok: true,
        action: 'wait_debounce',
        status: 'waiting_host_update_stable',
        waitingReason: 'file_write_stabilizing',
        targetKey,
        targetPath,
        targetSource
      };
    }
  }

  if (
    liveOnly
    && !ctx._inspectRecovery
    && !ctx._isHostRunning
    && tracker.lastLiveOnlySig === fileSig
    && tracker.lastLiveOnlyResult
    && (Date.now() - Number(tracker.lastLiveOnlyAt || 0)) < 15000
  ) {
    return tracker.lastLiveOnlyResult;
  }

  const inspectFn = typeof ctx._inspectRecovery === 'function'
    ? ctx._inspectRecovery
    : (opts) => inspectHostRecoveryState(opts);
  const inspected = inspectFn({
    asarPath: targetPath,
    stateDir,
    _platform: platform,
    _existsSync: ctx._existsSync,
    _readFileSync: ctx._readFileSync,
    _execFileSync: ctx._execFileSync,
    includeAsarSha256: true,
    ...(ctx.liveRuntimeVersion ? { liveRuntimeVersion: ctx.liveRuntimeVersion } : {})
  });

  const isHostRunningFn = typeof ctx._isHostRunning === 'function'
    ? ctx._isHostRunning
    : async () => {
      const cli = requireCliModule();
      return cli.isAntigravityHostRunning(targetPath, { platform });
    };
  const hostRunning = Boolean(await isHostRunningFn(targetPath));
  const hostJustClosed = tracker.hostWasRunning && !hostRunning;
  tracker.hostWasRunning = hostRunning;

  if (inspected.state === 'partial_or_corrupted' && inspected.reason === 'host_asar_corrupted_or_unreadable') {
    tracker.unreadableRetries += 1;
    if (tracker.unreadableRetries < maxUnreadableRetries) {
      writeTargetGuardState(stateDir, targetKey, {
        targetPath,
        targetSource,
        status: 'waiting_host_update_stable',
        waitingReason: 'asar_incomplete_waiting_write',
        daemonPid: process.pid
      });
      return {
        ok: true,
        action: 'wait_incomplete_write',
        status: 'waiting_host_update_stable',
        waitingReason: 'asar_incomplete_waiting_write',
        targetKey,
        targetPath,
        inspected
      };
    }
  } else {
    tracker.unreadableRetries = 0;
  }

  if (inspected.state === 'healthy') {
    const diskVersion = inspected.diskVersion || inspected.pluginVersion || null;
    const liveRuntimeVersion = ctx.liveRuntimeVersion || inspected.liveRuntimeVersion || readLiveRuntimeVersion(stateDir, ctx);
    const isMacProtectedHealthy = liveOnly
      || inspected.preflight?.reason === 'macos_asar_integrity_blocked'
      || inspected.preflight?.reason === 'macos_bundle_signature_blocked';
    const isDiskPatchOutdated = Boolean(
      !isMacProtectedHealthy
      && !inspected.preflight?.blocked
      && inspected.disk?.meter
      && diskVersion
      && liveRuntimeVersion
      && compareVersions(liveRuntimeVersion, diskVersion) > 0
    );
    if (isDiskPatchOutdated) {
      const lockProbe = probeFileWritableUnlocked(targetPath, {
        rawFs,
        _probeFileWritable: ctx._probeFileWritable
      });
      const hostLockedForUpgrade = !lockProbe.unlocked || (hostRunning && ctx.allowUpgradeWhileHostRunning !== true);
      if (hostLockedForUpgrade) {
        tracker.pendingDiskPatchUpgrade = true;
        tracker.lastHealthySig = null;
        tracker.lastHealthyStatus = null;
        writeTargetGuardState(stateDir, targetKey, {
          targetPath,
          targetSource,
          hostVersion: inspected.hostVersion,
          meterVersion: diskVersion,
          liveRuntimeVersion,
          diskRendererBuildId: inspected.diskRendererBuildId || null,
          asarSha256: inspected.asarSha256 || null,
          asarSize: fileStat.size,
          asarMtimeMs: fileStat.mtimeMs,
          status: 'waiting_for_host_unlock',
          waitingReason: 'waiting_for_host_unlock',
          lastError: null,
          hostRunning,
          daemonPid: process.pid
        });
        const unlockLogKey = `unlock_wait:${diskVersion}->${liveRuntimeVersion}`;
        if (tracker.lastNotifiedKey !== unlockLogKey) {
          tracker.lastNotifiedKey = unlockLogKey;
          appendGuardDiagnosticLog(stateDir, {
            event: 'disk_patch_upgrade_waiting_unlock',
            targetKey,
            hostVersion: inspected.hostVersion,
            status: 'waiting_for_host_unlock',
            reason: lockProbe.reason || 'host_running',
            asarSha256Prefix: inspected.asarSha256 || '',
            detail: `diskVersion=${diskVersion}, liveRuntimeVersion=${liveRuntimeVersion}`
          });
        }
        return {
          ok: true,
          action: 'waiting_for_host_unlock',
          status: 'waiting_for_host_unlock',
          waitingReason: 'waiting_for_host_unlock',
          diskVersion,
          liveRuntimeVersion,
          hostRunning,
          targetKey,
          targetPath,
          inspected
        };
      }

      const preUpgradeInstallerCheck = await checkHostInstallerRunning(targetPath, {
        platform,
        _isInstallerRunning: ctx._isInstallerRunning,
        _execFileSync: ctx._execFileSync
      });
      if (preUpgradeInstallerCheck.running) {
        tracker.pendingDiskPatchUpgrade = true;
        tracker.lastHealthySig = null;
        tracker.lastHealthyStatus = null;
        const waitReason = preUpgradeInstallerCheck.uncertain ? 'installer_check_uncertain' : 'installer_running';
        writeTargetGuardState(stateDir, targetKey, {
          targetPath,
          targetSource,
          status: 'waiting_host_update_stable',
          waitingReason: waitReason,
          asarSha256: null,
          asarSize: fileStat.size,
          asarMtimeMs: fileStat.mtimeMs,
          daemonPid: process.pid
        });
        return {
          ok: true,
          action: 'wait_installer_exit',
          status: 'waiting_host_update_stable',
          waitingReason: waitReason,
          targetKey,
          targetPath,
          targetSource
        };
      }

      cleanupStaleRecoveryTempFiles({
        stateDir,
        asarPath: inspected.asarPath,
        maxAgeMs: ctx.staleTempMaxAgeMs
      });
      const upgradeRecoverFn = typeof ctx._recoverHost === 'function'
        ? ctx._recoverHost
        : (opts) => recoverHostInstallation(opts);
      const tUp = Date.now();
      try {
        const upRes = await upgradeRecoverFn({
          asarPath: inspected.asarPath,
          stateDir,
          force: true,
          upgradeDiskPatch: true,
          noHotInject: true,
          skipGuardRefresh: true,
          silent: true,
          _platform: platform,
          _existsSync: ctx._existsSync,
          _readFileSync: ctx._readFileSync,
          _execFileSync: ctx._execFileSync
        });
        const upDurationMs = Date.now() - tUp;
        if (upRes?.action === 'locked') {
          tracker.pendingDiskPatchUpgrade = true;
          tracker.lastHealthySig = null;
          tracker.lastHealthyStatus = null;
          writeTargetGuardState(stateDir, targetKey, {
            targetPath,
            targetSource,
            hostVersion: inspected.hostVersion,
            meterVersion: diskVersion,
            liveRuntimeVersion,
            asarSha256: inspected.asarSha256 || null,
            status: 'waiting_for_host_unlock',
            waitingReason: 'waiting_for_host_unlock',
            lastError: null,
            hostRunning,
            daemonPid: process.pid
          });
          return {
            ok: true,
            action: 'waiting_for_host_unlock',
            status: 'waiting_for_host_unlock',
            waitingReason: 'waiting_for_host_unlock',
            diskVersion,
            liveRuntimeVersion,
            durationMs: upDurationMs,
            targetKey,
            targetPath,
            result: upRes
          };
        }
        if (upRes?.ok && (upRes.action === 'recovered' || upRes.action === 'noop')) {
          const postInspect = inspectFn({
            asarPath: targetPath,
            stateDir,
            _platform: platform,
            includeAsarSha256: true,
            ...(ctx.liveRuntimeVersion ? { liveRuntimeVersion: ctx.liveRuntimeVersion } : {})
          });
          const postStat = statFn(targetPath);
          const finalStatus = hostJustClosed ? 'host_closed_by_user' : 'healthy';
          const upgradedDiskVersion = postInspect?.diskVersion || upRes.upgradedDiskVersion || upRes.manifest?.meterVersion || liveRuntimeVersion;
          if (postStat) {
            const postFileSig = `${postStat.size}:${Math.floor(Number(postStat.mtimeMs) || 0)}`;
            tracker.lastFileSig = postFileSig;
            tracker.lastStableSha = postInspect?.asarSha256 || upRes.manifest?.patchedSha256 || null;
            tracker.stableCount = debounceStableChecks;
            const postManifestSig = statLightSig(path.join(stateDir, 'installation.json'));
            const postModulesSig = statLightSig(path.join(stateDir, 'modules.json'));
            const postRuntimeSig = statLightSig(path.join(stateDir, 'live-runtime', '.runtime-manifest.json'));
            tracker.lastHealthySig = `${postFileSig}|${postManifestSig}|${postModulesSig}|${postRuntimeSig}`;
            tracker.lastHealthyStatus = finalStatus;
            tracker.lastHealthyHostVersion = postInspect?.hostVersion || inspected.hostVersion || null;
            tracker.lastStateHeartbeatAt = Date.now();
          }
          tracker.pendingDiskRecoveryAfterExit = false;
          tracker.pendingDiskPatchUpgrade = false;
          tracker.lastProcessedSha = postInspect?.asarSha256 || upRes.manifest?.patchedSha256 || inspected.asarSha256 || null;
          tracker.lastProcessedStatus = 'healthy';
          const lastRecovery = {
            ok: true,
            at: new Date().toISOString(),
            durationMs: upDurationMs,
            action: 'upgraded_disk_patch',
            fromState: 'disk_patch_outdated',
            hostVersion: postInspect?.hostVersion || inspected.hostVersion,
            previousDiskVersion: diskVersion,
            upgradedDiskVersion,
            previousAsarSha256: inspected.asarSha256 || null,
            patchedAsarSha256: postInspect?.asarSha256 || upRes.manifest?.patchedSha256 || null,
            diskRendererBuildId: postInspect?.diskRendererBuildId || null,
            backupPath: upRes.versionBackupPath || null
          };
          writeTargetGuardState(stateDir, targetKey, {
            targetPath,
            targetSource,
            hostVersion: lastRecovery.hostVersion,
            meterVersion: upgradedDiskVersion,
            liveRuntimeVersion,
            diskRendererBuildId: lastRecovery.diskRendererBuildId,
            asarSha256: lastRecovery.patchedAsarSha256,
            ...(postStat ? { asarSize: postStat.size, asarMtimeMs: postStat.mtimeMs } : {}),
            status: finalStatus,
            waitingReason: finalStatus === 'host_closed_by_user' ? 'host_closed_stay_closed' : null,
            lastError: null,
            lastRecovery,
            lastProcessedSha: tracker.lastProcessedSha,
            lastProcessedStatus: 'healthy',
            hostRunning,
            daemonPid: process.pid
          });
          appendGuardDiagnosticLog(stateDir, {
            event: 'disk_patch_auto_upgraded',
            targetKey,
            hostVersion: lastRecovery.hostVersion,
            status: finalStatus,
            action: 'upgraded_disk_patch',
            reason: `${diskVersion} -> ${upgradedDiskVersion}`,
            durationMs: upDurationMs,
            asarSha256Prefix: lastRecovery.patchedAsarSha256 || ''
          });
          return {
            ok: true,
            action: 'upgraded_disk_patch',
            status: finalStatus,
            previousDiskVersion: diskVersion,
            upgradedDiskVersion,
            durationMs: upDurationMs,
            targetKey,
            targetPath,
            lastRecovery,
            result: upRes
          };
        }
      } catch (upErr) {
        if (isFileLockError(upErr)) {
          tracker.pendingDiskPatchUpgrade = true;
          tracker.lastHealthySig = null;
          tracker.lastHealthyStatus = null;
          writeTargetGuardState(stateDir, targetKey, {
            targetPath,
            targetSource,
            hostVersion: inspected.hostVersion,
            meterVersion: diskVersion,
            liveRuntimeVersion,
            asarSha256: inspected.asarSha256 || null,
            status: 'waiting_for_host_unlock',
            waitingReason: 'waiting_for_host_unlock',
            lastError: null,
            hostRunning,
            daemonPid: process.pid
          });
          return {
            ok: true,
            action: 'waiting_for_host_unlock',
            status: 'waiting_for_host_unlock',
            waitingReason: 'waiting_for_host_unlock',
            diskVersion,
            liveRuntimeVersion,
            targetKey,
            targetPath,
            inspected
          };
        }
        throw upErr;
      }
    }

    tracker.pendingDiskRecoveryAfterExit = false;
    tracker.pendingDiskPatchUpgrade = false;
    const status = hostRunning ? 'healthy' : (hostJustClosed || persisted.status === 'host_closed_by_user' ? 'host_closed_by_user' : 'healthy');
    const waitingReason = status === 'host_closed_by_user' ? 'host_closed_stay_closed' : null;
    tracker.lastHealthySig = currentIdleSig;
    tracker.lastHealthyStatus = status;
    tracker.lastHealthyHostVersion = inspected.hostVersion || null;
    tracker.lastStateHeartbeatAt = Date.now();
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      hostVersion: inspected.hostVersion,
      ...(diskVersion ? { meterVersion: diskVersion } : {}),
      diskRendererBuildId: inspected.diskRendererBuildId || null,
      asarSha256: inspected.asarSha256 || null,
      asarSize: fileStat.size,
      asarMtimeMs: fileStat.mtimeMs,
      status,
      waitingReason,
      hostRunning,
      daemonPid: process.pid
    });
    return {
      ok: true,
      action: 'healthy',
      status,
      waitingReason,
      hostRunning,
      targetKey,
      targetPath,
      inspected
    };
  }

  if (inspected.state === 'not_installed') {
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      hostVersion: inspected.hostVersion,
      asarSha256: inspected.asarSha256 || null,
      status: 'not_installed',
      waitingReason: 'no_prior_installation',
      hostRunning,
      daemonPid: process.pid
    });
    return {
      ok: true,
      action: 'noop_not_installed',
      status: 'not_installed',
      waitingReason: 'no_prior_installation',
      hostRunning,
      targetKey,
      targetPath,
      inspected
    };
  }

  const isMacProtected = liveOnly
    || inspected.preflight?.reason === 'macos_asar_integrity_blocked'
    || inspected.preflight?.reason === 'macos_bundle_signature_blocked';
  if (isMacProtected) {
    const status = 'macos_signature_protected';
    const waitingReason = hostRunning ? 'live_mount_only_on_signed_host' : 'waiting_signed_host_launch';
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      hostVersion: inspected.hostVersion,
      asarSha256: inspected.asarSha256 || null,
      status,
      waitingReason,
      hostRunning,
      daemonPid: process.pid
    });
    const liveOnlyOut = {
      ok: true,
      action: 'live_only_protected',
      status,
      waitingReason,
      hostRunning,
      targetKey,
      targetPath,
      inspected
    };
    if (liveOnly) {
      tracker.lastLiveOnlySig = fileSig;
      tracker.lastLiveOnlyAt = Date.now();
      tracker.lastLiveOnlyResult = liveOnlyOut;
    }
    return liveOnlyOut;
  }

  const currentSha = inspected.asarSha256 || `${inspected.hostVersion || 'unknown'}:${fileSig}`;

  if (inspected.disk?.meter && inspected.asarSha256) {
    try {
      const mp = path.join(stateDir, 'installation.json');
      if (fs.existsSync(mp)) {
        const m = JSON.parse(fs.readFileSync(mp, 'utf8'));
        const scopedTarget = (m?.targets && typeof m.targets === 'object') ? m.targets[targetKey] : null;
        const manifestPatchedSha = scopedTarget?.patchedSha256
          || (m?.installed && targetPath && normalizeTargetPathForCompare(m.installed) === normalizeTargetPathForCompare(targetPath) ? m.patchedSha256 : null);
        if (manifestPatchedSha && manifestPatchedSha === inspected.asarSha256) {
          tracker.pendingDiskRecoveryAfterExit = false;
          tracker.lastProcessedSha = currentSha;
          tracker.lastProcessedStatus = 'healthy';
          const status = hostRunning ? 'healthy' : (hostJustClosed || persisted.status === 'host_closed_by_user' ? 'host_closed_by_user' : 'healthy');
          tracker.lastHealthySig = currentIdleSig;
          tracker.lastHealthyStatus = status;
          tracker.lastHealthyHostVersion = inspected.hostVersion || null;
          tracker.lastStateHeartbeatAt = Date.now();
          writeTargetGuardState(stateDir, targetKey, {
            targetPath,
            targetSource,
            hostVersion: inspected.hostVersion,
            meterVersion: scopedTarget?.meterVersion || m.meterVersion || null,
            diskRendererBuildId: inspected.diskRendererBuildId || null,
            asarSha256: inspected.asarSha256,
            status,
            waitingReason: null,
            lastError: null,
            lastProcessedSha: currentSha,
            lastProcessedStatus: 'healthy',
            hostRunning,
            daemonPid: process.pid
          });
          appendGuardDiagnosticLog(stateDir, {
            event: 'upgrade_detected_skip_rollback',
            targetKey,
            hostVersion: inspected.hostVersion,
            status,
            reason: inspected.state || 'manifest_patched_sha_matches',
            asarSha256Prefix: currentSha,
            detail: `manifestMeterVersion=${scopedTarget?.meterVersion || m.meterVersion || 'unknown'}, guardVersion=${PROJECT_VERSION}`
          });
          return {
            ok: true,
            action: 'upgrade_skip_rollback',
            status,
            waitingReason: null,
            hostRunning,
            targetKey,
            targetPath,
            inspected
          };
        }
      }
    } catch {}
  }

  if (inspected.preflight?.blocked) {
    const status = inspected.preflight.reason === 'host_structure_unsupported'
      ? 'unknown_anchor_blocked'
      : 'recovery_failed';
    const alreadyLogged = tracker.lastProcessedSha === currentSha && tracker.lastProcessedStatus === status;
    tracker.lastProcessedSha = currentSha;
    tracker.lastProcessedStatus = status;
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      hostVersion: inspected.hostVersion,
      asarSha256: inspected.asarSha256 || null,
      status,
      waitingReason: inspected.preflight.reason || 'preflight_blocked',
      lastError: inspected.preflight.guidance || inspected.preflight.reason,
      lastProcessedSha: currentSha,
      lastProcessedStatus: status,
      hostRunning,
      daemonPid: process.pid
    });
    if (!alreadyLogged) {
      const notifRes = sendSystemNotification({
        kind: 'incompatible',
        version: inspected.hostVersion || ''
      }, { platform, stateDir, lang: ctx.lang, _sendNotification: ctx._sendNotification, _execFileSync: ctx._execFileSync });
      if (notifRes.ok) {
        writeTargetGuardState(stateDir, targetKey, {
          lastNotification: notifRes.record
        });
      }
      appendGuardDiagnosticLog(stateDir, {
        event: 'recovery_blocked',
        targetKey,
        hostVersion: inspected.hostVersion,
        status,
        reason: inspected.preflight.reason,
        asarSha256Prefix: currentSha,
        detail: inspected.preflight.guidance
      });
    }
    return {
      ok: false,
      action: 'blocked',
      status,
      reason: inspected.preflight.reason,
      guidance: inspected.preflight.guidance,
      hostRunning,
      targetKey,
      targetPath,
      inspected
    };
  }

  if (
    !ctx.forceRetry
    && tracker.lastProcessedSha === currentSha
    && tracker.lastProcessedStatus
    && tracker.lastProcessedStatus !== 'waiting_host_exit_for_recovery'
  ) {
    return {
      ok: tracker.lastProcessedStatus === 'healthy',
      action: 'deduped_already_handled',
      status: tracker.lastProcessedStatus,
      waitingReason: persisted.waitingReason || null,
      hostRunning,
      targetKey,
      targetPath,
      inspected
    };
  }

  if (hostRunning && ctx.allowWriteWhileHostRunning !== true) {
    const firstDefer = !tracker.pendingDiskRecoveryAfterExit || persisted.status !== 'waiting_host_exit_for_recovery';
    tracker.pendingDiskRecoveryAfterExit = true;
    tracker.lastHealthySig = null;
    tracker.lastHealthyStatus = null;
    const status = 'waiting_host_exit_for_recovery';
    const waitingReason = 'host_running_defer_disk_recovery';
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      hostVersion: inspected.hostVersion,
      asarSha256: inspected.asarSha256 || null,
      status,
      waitingReason,
      hostRunning: true,
      daemonPid: process.pid
    });
    const notifyKey = `defer:${currentSha}`;
    const shouldHandOffNotifyToAutoCycle = Boolean(
      ctx.deferAutoCycleNotification === true
      && platform === 'win32'
      && !liveOnly
      && inspected.state === 'overwritten_by_host_update'
      && !inspected.preflight?.blocked
    );
    let pendingDeferNotify = false;
    if (firstDefer) {
      let notifRecord = null;
      if (tracker.lastNotifiedKey !== notifyKey) {
        if (shouldHandOffNotifyToAutoCycle) {
          pendingDeferNotify = true;
        } else {
          tracker.lastNotifiedKey = notifyKey;
          const notifRes = sendSystemNotification({
            kind: 'restart_required',
            version: inspected.hostVersion || ''
          }, { platform, stateDir, lang: ctx.lang, _sendNotification: ctx._sendNotification, _execFileSync: ctx._execFileSync });
          if (notifRes.ok) {
            notifRecord = notifRes.record;
            writeTargetGuardState(stateDir, targetKey, {
              lastNotification: notifRecord
            });
          }
        }
      }
      appendGuardDiagnosticLog(stateDir, {
        event: 'recovery_deferred_host_running',
        targetKey,
        hostVersion: inspected.hostVersion,
        status,
        reason: inspected.reason,
        asarSha256Prefix: currentSha,
        detail: notifRecord ? `notified=${notifRecord.kind}` : (pendingDeferNotify ? 'notify_deferred_for_auto_cycle_check' : undefined)
      });
    }
    return {
      ok: true,
      action: 'defer_until_host_exit',
      status,
      waitingReason,
      hostRunning: true,
      pendingDeferNotify,
      notifyKey,
      targetKey,
      targetPath,
      inspected
    };
  }

  const preWriteInstallerCheck = await checkHostInstallerRunning(targetPath, {
    platform,
    _isInstallerRunning: ctx._isInstallerRunning,
    _execFileSync: ctx._execFileSync
  });
  if (preWriteInstallerCheck.running) {
    tracker.lastHealthySig = null;
    tracker.lastHealthyStatus = null;
    tracker.stableCount = 0;
    const waitReason = preWriteInstallerCheck.uncertain ? 'installer_check_uncertain' : 'installer_running';
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      status: 'waiting_host_update_stable',
      waitingReason: waitReason,
      asarSha256: null,
      asarSize: fileStat.size,
      asarMtimeMs: fileStat.mtimeMs,
      daemonPid: process.pid
    });
    return {
      ok: true,
      action: 'wait_installer_exit',
      status: 'waiting_host_update_stable',
      waitingReason: waitReason,
      targetKey,
      targetPath,
      targetSource
    };
  }

  cleanupStaleRecoveryTempFiles({
    stateDir,
    asarPath: inspected.asarPath,
    maxAgeMs: ctx.staleTempMaxAgeMs
  });
  const recoverFn = typeof ctx._recoverHost === 'function'
    ? ctx._recoverHost
    : (opts) => recoverHostInstallation(opts);

  const t0 = Date.now();
  try {
    const res = await recoverFn({
      asarPath: inspected.asarPath,
      stateDir,
      noHotInject: true,
      skipGuardRefresh: true,
      silent: true,
      _platform: platform,
      _existsSync: ctx._existsSync,
      _readFileSync: ctx._readFileSync,
      _execFileSync: ctx._execFileSync
    });
    const durationMs = Date.now() - t0;

    if (res?.action === 'locked') {
      tracker.pendingDiskRecoveryAfterExit = true;
      tracker.lastHealthySig = null;
      tracker.lastHealthyStatus = null;
      const status = 'waiting_host_exit_for_recovery';
      const lockNotifyKey = `locked_retry:${currentSha}`;
      let lockNotifRecord = null;
      if (tracker.lastNotifiedKey !== lockNotifyKey) {
        tracker.lastNotifiedKey = lockNotifyKey;
        const notifRes = sendSystemNotification({
          kind: 'locked_retry',
          version: inspected.hostVersion || ''
        }, { platform, stateDir, lang: ctx.lang, _sendNotification: ctx._sendNotification, _execFileSync: ctx._execFileSync });
        if (notifRes.ok) {
          lockNotifRecord = notifRes.record;
        }
      }
      writeTargetGuardState(stateDir, targetKey, {
        targetPath,
        targetSource,
        hostVersion: inspected.hostVersion,
        asarSha256: inspected.asarSha256 || null,
        status,
        waitingReason: 'host_asar_locked',
        hostRunning: false,
        ...(lockNotifRecord ? { lastNotification: lockNotifRecord } : {}),
        daemonPid: process.pid
      });
      appendGuardDiagnosticLog(stateDir, {
        event: 'recovery_locked_retry_later',
        targetKey,
        hostVersion: inspected.hostVersion,
        status,
        reason: res.reason || 'host_asar_locked',
        durationMs,
        asarSha256Prefix: currentSha,
        detail: lockNotifRecord ? `notified=${lockNotifRecord.kind}` : undefined
      });
      return {
        ok: true,
        action: 'locked_deferred',
        status,
        waitingReason: 'host_asar_locked',
        durationMs,
        targetKey,
        targetPath,
        result: res
      };
    }

    if (res?.action === 'blocked') {
      const status = res.reason === 'host_structure_unsupported' ? 'unknown_anchor_blocked' : 'recovery_failed';
      tracker.lastProcessedSha = currentSha;
      tracker.lastProcessedStatus = status;
      writeTargetGuardState(stateDir, targetKey, {
        targetPath,
        targetSource,
        hostVersion: inspected.hostVersion,
        asarSha256: inspected.asarSha256 || null,
        status,
        waitingReason: res.reason || 'preflight_blocked',
        lastError: res.guidance || res.reason,
        lastProcessedSha: currentSha,
        lastProcessedStatus: status,
        daemonPid: process.pid
      });
      appendGuardDiagnosticLog(stateDir, {
        event: 'recovery_blocked',
        targetKey,
        hostVersion: inspected.hostVersion,
        status,
        reason: res.reason,
        durationMs,
        asarSha256Prefix: currentSha
      });
      return {
        ok: false,
        action: 'blocked',
        status,
        reason: res.reason,
        durationMs,
        targetKey,
        targetPath,
        result: res
      };
    }

    if (res?.ok && (res.action === 'recovered' || res.action === 'noop')) {
      const postInspect = inspectFn({
        asarPath: targetPath,
        stateDir,
        _platform: platform,
        includeAsarSha256: true
      });
      const postStat = statFn(targetPath);
      const finalStatus = hostJustClosed ? 'host_closed_by_user' : 'healthy';
      if (postStat) {
        const postFileSig = `${postStat.size}:${Math.floor(Number(postStat.mtimeMs) || 0)}`;
        tracker.lastFileSig = postFileSig;
        tracker.lastStableSha = postInspect?.asarSha256 || res.manifest?.patchedSha256 || null;
        tracker.stableCount = debounceStableChecks;
        const postManifestSig = statLightSig(path.join(stateDir, 'installation.json'));
        const postModulesSig = statLightSig(path.join(stateDir, 'modules.json'));
        const postRuntimeSig = statLightSig(path.join(stateDir, 'live-runtime', '.runtime-manifest.json'));
        tracker.lastHealthySig = `${postFileSig}|${postManifestSig}|${postModulesSig}|${postRuntimeSig}`;
        tracker.lastHealthyStatus = finalStatus;
        tracker.lastHealthyHostVersion = res.hostVersion || inspected.hostVersion || null;
        tracker.lastStateHeartbeatAt = Date.now();
      }
      tracker.pendingDiskRecoveryAfterExit = false;
      tracker.lastProcessedSha = postInspect?.asarSha256 || res.manifest?.patchedSha256 || currentSha;
      tracker.lastProcessedStatus = 'healthy';
      const lastRecovery = {
        ok: true,
        at: new Date().toISOString(),
        durationMs,
        action: res.action,
        fromState: res.previousState || inspected.state,
        hostVersion: res.hostVersion || inspected.hostVersion,
        previousAsarSha256: inspected.asarSha256 || null,
        patchedAsarSha256: postInspect?.asarSha256 || res.manifest?.patchedSha256 || null,
        diskRendererBuildId: postInspect?.diskRendererBuildId || null,
        backupPath: res.versionBackupPath || null
      };
      let recoveredNotifRecord = null;
      if (res.action === 'recovered') {
        const notifyKey = `recovered:${lastRecovery.patchedAsarSha256 || currentSha}`;
        if (tracker.lastNotifiedKey !== notifyKey) {
          tracker.lastNotifiedKey = notifyKey;
          const notifRes = sendSystemNotification({
            kind: 'recovered',
            version: lastRecovery.hostVersion || ''
          }, { platform, stateDir, lang: ctx.lang, _sendNotification: ctx._sendNotification, _execFileSync: ctx._execFileSync });
          if (notifRes.ok) {
            recoveredNotifRecord = notifRes.record;
          }
        }
      }
      writeTargetGuardState(stateDir, targetKey, {
        targetPath,
        targetSource,
        hostVersion: lastRecovery.hostVersion,
        diskRendererBuildId: lastRecovery.diskRendererBuildId,
        asarSha256: lastRecovery.patchedAsarSha256,
        ...(postStat ? { asarSize: postStat.size, asarMtimeMs: postStat.mtimeMs } : {}),
        status: finalStatus,
        waitingReason: finalStatus === 'host_closed_by_user' ? 'host_closed_stay_closed' : null,
        lastError: null,
        lastRecovery,
        ...(recoveredNotifRecord ? { lastNotification: recoveredNotifRecord } : {}),
        lastProcessedSha: tracker.lastProcessedSha,
        lastProcessedStatus: 'healthy',
        hostRunning: false,
        daemonPid: process.pid
      });
      appendGuardDiagnosticLog(stateDir, {
        event: 'recovery_succeeded',
        targetKey,
        hostVersion: lastRecovery.hostVersion,
        status: finalStatus,
        action: res.action,
        reason: lastRecovery.fromState,
        durationMs,
        asarSha256Prefix: lastRecovery.patchedAsarSha256 || currentSha,
        detail: recoveredNotifRecord ? `notified=${recoveredNotifRecord.kind}` : undefined
      });
      return {
        ok: true,
        action: res.action,
        status: finalStatus,
        durationMs,
        targetKey,
        targetPath,
        lastRecovery,
        result: res
      };
    }

    const failStatus = 'recovery_failed';
    tracker.lastProcessedSha = currentSha;
    tracker.lastProcessedStatus = failStatus;
    const errMsg = res?.error || res?.reason || 'unknown_recovery_failure';
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      hostVersion: inspected.hostVersion,
      asarSha256: inspected.asarSha256 || null,
      status: failStatus,
      waitingReason: errMsg,
      lastError: errMsg,
      lastProcessedSha: currentSha,
      lastProcessedStatus: failStatus,
      daemonPid: process.pid
    });
    appendGuardDiagnosticLog(stateDir, {
      event: 'recovery_failed',
      targetKey,
      hostVersion: inspected.hostVersion,
      status: failStatus,
      reason: errMsg,
      durationMs,
      asarSha256Prefix: currentSha
    });
    return {
      ok: false,
      action: 'failed',
      status: failStatus,
      reason: errMsg,
      durationMs,
      targetKey,
      targetPath,
      result: res
    };
  } catch (err) {
    const durationMs = Date.now() - t0;
    const msg = err?.message || String(err);
    const rolledBack = /rollback|回滚|中止写入|checksum mismatch|语法编译断言/i.test(msg);
    const failStatus = rolledBack ? 'rolled_back' : 'recovery_failed';
    tracker.lastProcessedSha = currentSha;
    tracker.lastProcessedStatus = failStatus;
    const lastRecovery = {
      ok: false,
      at: new Date().toISOString(),
      durationMs,
      action: failStatus,
      fromState: inspected.state,
      hostVersion: inspected.hostVersion,
      error: redactDiagnosticText(msg)
    };
    writeTargetGuardState(stateDir, targetKey, {
      targetPath,
      targetSource,
      hostVersion: inspected.hostVersion,
      asarSha256: inspected.asarSha256 || null,
      status: failStatus,
      waitingReason: failStatus,
      lastError: redactDiagnosticText(msg),
      lastRecovery,
      lastProcessedSha: currentSha,
      lastProcessedStatus: failStatus,
      daemonPid: process.pid
    });
    appendGuardDiagnosticLog(stateDir, {
      event: rolledBack ? 'recovery_rolled_back' : 'recovery_exception',
      targetKey,
      hostVersion: inspected.hostVersion,
      status: failStatus,
      reason: msg,
      durationMs,
      asarSha256Prefix: currentSha
    });
    return {
      ok: false,
      action: failStatus,
      status: failStatus,
      reason: redactDiagnosticText(msg),
      durationMs,
      targetKey,
      targetPath
    };
  }
}

function isAsarVirtualPath(p) {
  return /\.asar(?:[\\/]|$)/i.test(String(p || ''));
}

function isAbsoluteAnyPlatform(p) {
  const s = String(p || '').trim();
  if (!s) return false;
  return path.isAbsolute(s) || path.win32.isAbsolute(s) || path.posix.isAbsolute(s);
}

function isRealDiskDirectory(dirPath) {
  const p = String(dirPath || '').trim();
  if (!p || isAsarVirtualPath(p)) return false;
  try {
    return fs.existsSync(p) && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function isRealDiskFile(filePath) {
  const p = String(filePath || '').trim();
  if (!p || isAsarVirtualPath(p)) return false;
  try {
    return fs.existsSync(p) && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function quoteWin32Argv(arg) {
  const str = String(arg ?? '');
  if (str.length === 0) return '""';
  const escaped = str
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\+)$/, '$1$1');
  return `"${escaped}"`;
}

function spawnPersistentGuardDaemon(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const platform = options.platform || process.platform;
  const runtime = ensureStableGuardRuntime({ stateDir, sourceDir: options.sourceDir || DEFAULT_SOURCE_ROOT, skipSync: options.skipRuntimeSync === true });
  const resolvedNode = ensureStableGuardNodePath({
    stateDir,
    platform,
    targetPath: options.targetPath,
    nodePath: options.nodePath,
    env: options.env,
    homeDir: options.homeDir,
    _existsSync: options._existsSync,
    _execPath: options._execPath,
    _isElectron: options._isElectron,
    _probeNodeVersion: options._probeNodeVersion,
    _execFileSync: options._execFileSync
  });
  const nodePath = resolvedNode.nodePath;
  const needsElectronRunAsNode = isElectronExecutable(nodePath);
  const runtimeKind = needsElectronRunAsNode ? 'electron_fallback' : 'standalone_node';
  const targetKey = options.targetKey || (options.targetPath ? computeAsarTargetKey(path.resolve(String(options.targetPath))) : 'default');
  if (options.forceSpawn !== true && options.restartDaemon !== true) {
    const existingLock = readTargetGuardLock(stateDir, targetKey);
    const pidAliveFn = typeof options._isPidAlive === 'function' ? options._isPidAlive : isPidAlive;
    if (existingLock && existingLock.pid && pidAliveFn(existingLock.pid)) {
      return {
        ok: true,
        alreadyRunning: true,
        pid: existingLock.pid,
        instanceToken: existingLock.instanceToken || null,
        cliPath: runtime.cliPath,
        nodePath,
        runtimeKind,
        method: 'already_running_guard_lock'
      };
    }
  }
  const args = [runtime.cliPath, 'watch', '--persistent', '--no-launch', '--silent'];
  if (options.targetPath) args.push('--path', path.resolve(String(options.targetPath)));
  if (options.port) args.push('--port', String(options.port));
  if (options.liveOnly) args.push('--live-only');
  if (options.stateDir) args.push('--state-dir', stateDir);

  if (typeof options._spawnDaemon === 'function') {
    const pid = options._spawnDaemon(nodePath, args, { stateDir, platform, runtime, needsElectronRunAsNode, runtimeKind });
    return { ok: true, pid: pid || null, cliPath: runtime.cliPath, nodePath, runtimeKind, method: 'custom' };
  }

  if (!isRealDiskFile(runtime.cliPath)) {
    return {
      ok: false,
      pid: null,
      error: '未找到常驻守护运行组件，请重新执行一次插件安装',
      errorCode: 'guard_runtime_cli_missing',
      cliPath: runtime.cliPath,
      nodePath,
      runtimeKind,
      method: 'aborted_missing_cli'
    };
  }

  if (
    !nodePath
    || isAsarVirtualPath(nodePath)
    || (!options._existsSync && isAbsoluteAnyPlatform(nodePath) && !isRealDiskFile(nodePath))
  ) {
    return {
      ok: false,
      pid: null,
      error: '未找到常驻守护所需的独立 Node 运行时',
      errorCode: 'guard_node_missing',
      cliPath: runtime.cliPath,
      nodePath,
      runtimeKind,
      method: 'aborted_missing_node'
    };
  }

  const spawnCwd = isRealDiskDirectory(path.dirname(runtime.cliPath))
    ? path.dirname(runtime.cliPath)
    : (isRealDiskDirectory(stateDir) ? stateDir : os.tmpdir());

  const childEnv = {
    ...process.env,
    ...(options.stateDir ? { AG_METER_STATE_DIR: stateDir } : {})
  };
  if (needsElectronRunAsNode) {
    childEnv.ELECTRON_RUN_AS_NODE = '1';
  } else {
    delete childEnv.ELECTRON_RUN_AS_NODE;
  }

  if (
    platform === 'win32'
    && !needsElectronRunAsNode
    && options.useWmi !== false
    && (!isTestEnvironment() || typeof options._launchBridgeViaWin32Wmi === 'function')
  ) {
    try {
      const launchWmi = typeof options._launchBridgeViaWin32Wmi === 'function'
        ? options._launchBridgeViaWin32Wmi
        : requireCliModule().launchBridgeViaWin32Wmi;
      const cmdLine = [nodePath, ...args].map(quoteWin32Argv).join(' ');
      const wmi = launchWmi(cmdLine, spawnCwd, childEnv);
      if (wmi && wmi.ok && wmi.pid) {
        return { ok: true, pid: wmi.pid, cliPath: runtime.cliPath, nodePath, runtimeKind, method: 'win32_wmi_hidden' };
      }
    } catch {}
  }

  let child = null;
  try {
    child = spawn(nodePath, args, {
      cwd: spawnCwd,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: childEnv
    });
    if (child && typeof child.on === 'function') {
      child.on('error', () => {});
    }
  } catch (err) {
    return {
      ok: false,
      pid: null,
      error: err?.message || String(err),
      errorCode: err?.code === 'ENOENT' ? 'guard_node_missing' : 'guard_spawn_failed',
      cliPath: runtime.cliPath,
      nodePath,
      runtimeKind,
      method: 'detached_spawn_failed'
    };
  }
  if (!child || !child.pid) {
    return {
      ok: false,
      pid: null,
      error: '未能启动常驻守护后台进程',
      errorCode: 'guard_spawn_failed',
      cliPath: runtime.cliPath,
      nodePath,
      runtimeKind,
      method: 'detached_spawn_failed'
    };
  }
  if (typeof child.unref === 'function') {
    try { child.unref(); } catch {}
  }
  return { ok: true, pid: child.pid, cliPath: runtime.cliPath, nodePath, runtimeKind, method: 'detached_spawn' };
}

function getHostGuardOverview(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const platform = options.platform || process.platform;
  const shouldAutoDetectNativePlugin = typeof options.isNativePlugin !== 'boolean'
    && options.detectNativePlugin !== false
    && (!isTestEnvironment() || Boolean(options.homeDir || options.pluginDir || options.detectNativePlugin === true));
  const isNativePlugin = isNativePluginModeActive({
    ...options,
    ...(shouldAutoDetectNativePlugin ? { detectNativePlugin: true } : {})
  });
  const sidecarLease = readSidecarLeaseDiagnostics(stateDir);
  const cfg = loadModulesConfig({ stateDir, platform });
  const guardCfg = cfg?.modules?.hostGuard || null;
  const dualCoexistGuarded = isDualCoexistGuardedActive(stateDir, platform, guardCfg, isNativePlugin);
  const prefInfo = resolveHostGuardPreference(guardCfg, { platform, isNativePlugin, dualCoexistGuarded });
  const customPath = options.asarPath || options.path || guardCfg?.targetPath || null;

  const inspected = inspectHostRecoveryState({
    asarPath: customPath,
    stateDir,
    _platform: platform,
    homeDir: options.homeDir,
    localAppData: options.localAppData,
    programFiles: options.programFiles,
    extraCandidates: options.extraCandidates,
    includeAsarSha256: options.includeAsarSha256 === true,
    ...(options.liveRuntimeVersion ? { liveRuntimeVersion: options.liveRuntimeVersion } : {}),
    _existsSync: options._existsSync,
    _readFileSync: options._readFileSync,
    _execFileSync: options._execFileSync
  });

  const targetKey = inspected.targetKey || (inspected.asarPath ? computeAsarTargetKey(inspected.asarPath) : 'default');
  const paths = getTargetGuardPaths(stateDir, targetKey);
  const targetState = readTargetGuardState(stateDir, targetKey) || {};
  const targetLock = readTargetGuardLock(stateDir, targetKey);

  let fallbackWatchPid = null;
  const rawWatchPid = readFallbackWatchPid(stateDir);
  if (rawWatchPid && isPidAlive(rawWatchPid)) {
    fallbackWatchPid = rawWatchPid;
  }

  const lockAlive = Boolean(targetLock && isPidAlive(targetLock.pid));
  const daemonPid = lockAlive ? targetLock.pid : fallbackWatchPid;
  const daemonRunning = Boolean(daemonPid);
  const daemonMode = lockAlive ? (targetLock.mode || 'persistent') : (fallbackWatchPid ? 'watch' : null);

  const autostart = getAutostartStatus({
    platform,
    homeDir: options.homeDir,
    exec: options.exec
  });

  const liveRuntimeCliPath = path.join(stateDir, 'live-runtime', 'cli.js');
  const stableRuntimeReady = fs.existsSync(liveRuntimeCliPath);

  const effectiveEnabled = Boolean(prefInfo.effectiveEnabled);
  const isUninstalledHost = inspected.state === 'not_installed';
  const silentLauncherExists = platform === 'win32' ? fs.existsSync(paths.vbsLauncherPath) : false;
  const driftReasons = [];
  if (!effectiveEnabled || isUninstalledHost) {
    if (daemonRunning) driftReasons.push('daemon_running_while_disabled');
    if (autostart.enabled) driftReasons.push('autostart_registered_while_disabled');
    if (silentLauncherExists) driftReasons.push('silent_launcher_leftover');
  } else {
    if (!daemonRunning) driftReasons.push('daemon_not_running_while_enabled');
    if (autostart.supported && !autostart.enabled) driftReasons.push('autostart_missing_while_enabled');
  }
  const configDrift = driftReasons.length > 0;

  let derivedStatus = targetState.status || 'idle';
  if (isNativePlugin && !dualCoexistGuarded) {
    derivedStatus = configDrift ? 'disabled_drift' : 'official_plugin_managed';
  } else if (inspected.state === 'host_missing') {
    derivedStatus = 'host_missing';
  } else if (inspected.state === 'not_installed') {
    derivedStatus = 'not_installed';
  } else if (inspected.preflight?.reason === 'macos_asar_integrity_blocked' || inspected.preflight?.reason === 'macos_bundle_signature_blocked') {
    derivedStatus = 'macos_signature_protected';
  } else if (inspected.preflight?.reason === 'host_structure_unsupported') {
    derivedStatus = 'unknown_anchor_blocked';
  } else if (inspected.state === 'overwritten_by_host_update' || inspected.state === 'stale_host_version' || inspected.state === 'partial_or_corrupted') {
    if (targetState.status === 'waiting_host_exit_for_recovery' || targetState.status === 'recovery_failed' || targetState.status === 'rolled_back') {
      derivedStatus = targetState.status;
    } else {
      derivedStatus = 'overwritten_waiting_recovery';
    }
  } else if (!effectiveEnabled && configDrift) {
    derivedStatus = 'disabled_drift';
  } else if (!effectiveEnabled) {
    derivedStatus = 'disabled';
  } else if (inspected.state === 'healthy') {
    if (targetState.status === 'waiting_for_host_unlock') derivedStatus = 'waiting_for_host_unlock';
    else if (targetState.status === 'host_closed_by_user') derivedStatus = 'host_closed_by_user';
    else derivedStatus = 'healthy';
  }

  const supportBoundary = dualCoexistGuarded
    ? {
      platform,
      officialEntryAutoRecover: true,
      companionEntrySupported: true,
      diskPatchPolicy: 'dual_coexist_guarded',
      note: '当前处于官方原生插件与桌面 ASAR 双模共存模式，常驻恢复守护已接管桌面补丁并在文件锁释放后自动追新'
    }
    : (isNativePlugin
      ? {
        platform,
        officialEntryAutoRecover: true,
        companionEntrySupported: true,
        diskPatchPolicy: 'official_plugin_managed',
        note: '当前为官方原生插件模式，客户端更新后由宿主插件系统自动加载，无需外部恢复守护'
      }
      : (platform === 'darwin'
        ? {
          platform: 'darwin',
          officialEntryAutoRecover: false,
          companionEntrySupported: true,
          diskPatchPolicy: 'official_signature_preserved',
          note: 'macOS 保持官方 app.asar 与代码签名不改盘，普通 Dock 或访达启动无回环调试端口时需通过伴随启动或带参数入口挂载'
        }
        : {
          platform,
          officialEntryAutoRecover: true,
          companionEntrySupported: true,
          diskPatchPolicy: 'safe_window_auto_recover',
          note: 'Windows 启用常驻恢复后，宿主官方更新覆盖或修复安装将在安全窗口自动备份新版并恢复已启用插件. 若官方更新器先拉起未开调试端口的窗口，正常退出客户端后立即自动补做磁盘恢复'
        }));

  const effectiveNeedsRecovery = (isNativePlugin && !dualCoexistGuarded) ? false : Boolean(inspected.needsRecovery);

  return {
    ok: true,
    enabled: effectiveEnabled,
    nativePluginMode: isNativePlugin,
    dualCoexistGuarded,
    managedByOfficialPlugin: Boolean(isNativePlugin && !dualCoexistGuarded),
    preference: prefInfo.preference,
    disabledBy: prefInfo.disabledBy,
    legacyDisabledPromptNeeded: Boolean(prefInfo.legacyPromptNeeded),
    mode: guardCfg?.mode || 'auto',
    platform,
    targetKey,
    targetPath: inspected.asarPath || customPath || null,
    targetSource: inspected.targetSource || 'not_found',
    recordedTargetMissing: Boolean(inspected.recordedTargetMissing),
    recordedTargetPath: inspected.recordedTargetPath || null,
    hostRecordedVersion: inspected.manifestVersion || null,
    hostDiskVersion: inspected.hostVersion || null,
    diskPatched: Boolean(inspected.disk?.meter),
    diskVersion: inspected.diskVersion || inspected.pluginVersion || null,
    liveRuntimeVersion: inspected.liveRuntimeVersion || null,
    diskPatchOutdated: Boolean(inspected.diskPatchOutdated),
    diskRendererBuildId: inspected.diskRendererBuildId || null,
    recoveryState: inspected.state,
    recoveryReason: inspected.reason || null,
    needsRecovery: effectiveNeedsRecovery,
    preflightBlocked: Boolean(inspected.preflight?.blocked),
    preflightReason: inspected.preflight?.reason || null,
    preflightGuidance: inspected.preflight?.guidance || null,
    status: derivedStatus,
    configDrift,
    driftReasons,
    waitingReason: (isNativePlugin && !dualCoexistGuarded) ? null : (targetState.waitingReason || (inspected.needsRecovery ? inspected.reason : null)),
    lastError: targetState.lastError || null,
    lastRecovery: targetState.lastRecovery || null,
    lastNotification: targetState.lastNotification || null,
    lastEventAt: targetState.updatedAt || null,
    daemonRunning,
    daemonPid,
    daemonMode,
    autostartSupported: Boolean(autostart.supported),
    autostartRegistered: Boolean(autostart.enabled),
    autostartKind: autostart.kind || null,
    autostartCommand: autostart.command || null,
    autostartFile: autostart.file || null,
    silentLauncherExists,
    stableRuntimeReady,
    liveRuntimeCliPath: stableRuntimeReady ? liveRuntimeCliPath : null,
    sidecarLeaseAlive: sidecarLease.sidecarLeaseAlive,
    sidecarPid: sidecarLease.sidecarPid,
    sidecarVersion: sidecarLease.sidecarVersion,
    logPath: paths.logPath,
    supportBoundary
  };
}

async function enableHostGuard(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  if (
    process.env.AG_METER_TEST_MODE === '1' &&
    options.allowNonIsolatedInTest !== true &&
    !isIsolatedTestPath(stateDir)
  ) {
    throw new Error(`测试模式禁止在非隔离目录启用常驻守护: ${stateDir}`);
  }
  const platform = options.platform || process.platform;
  const preCfg = loadModulesConfig({ stateDir, platform });
  const nativePolicy = resolveNativePluginGuardPolicy(stateDir, platform, preCfg?.modules?.hostGuard, options);
  if (nativePolicy.isNativePlugin && !nativePolicy.dualCoexistGuarded && !nativePolicy.hasDesktopAsarTarget) {
    return {
      ok: false,
      unsupportedInNativePlugin: true,
      action: 'managed_by_official_plugin',
      error: '官方原生插件模式无需启用外部宿主恢复守护',
      overview: getHostGuardOverview({ ...options, stateDir, platform, isNativePlugin: true })
    };
  }
  const customPath = options.asarPath || options.path || null;

  const resolved = resolveAsarTarget(customPath, {
    stateDir,
    platform,
    homeDir: options.homeDir,
    localAppData: options.localAppData,
    programFiles: options.programFiles,
    extraCandidates: options.extraCandidates,
    env: options.env
  });
  if (customPath && !resolved.ok) {
    return { ok: false, action: 'invalid_target', error: resolved.error || '指定的 app.asar 路径不存在' };
  }

  const targetPath = resolved.ok ? resolved.asarPath : null;
  const targetKey = targetPath ? computeAsarTargetKey(targetPath) : 'default';
  const liveOnly = Boolean(options.liveOnly || platform === 'darwin');
  const mode = liveOnly ? 'live-only' : 'auto';

  const runtime = ensureStableGuardRuntime({ stateDir, sourceDir: options.sourceDir || DEFAULT_SOURCE_ROOT, skipSync: options.skipRuntimeSync === true });
  const resolvedNode = ensureStableGuardNodePath({
    stateDir,
    platform,
    targetPath: customPath ? path.resolve(String(customPath)) : (targetPath || null),
    nodePath: options.nodePath,
    env: options.env,
    homeDir: options.homeDir,
    _existsSync: options._existsSync,
    _execPath: options._execPath,
    _isElectron: options._isElectron,
    _probeNodeVersion: options._probeNodeVersion,
    _execFileSync: options._execFileSync
  });
  const effectiveNodePath = resolvedNode.nodePath;

  const cfg = loadModulesConfig({ stateDir, platform });
  cfg.modules.hostGuard = {
    enabled: true,
    preference: options.preserveDefaultPreference === true ? 'default' : 'enabled',
    disabledBy: null,
    legacyPromptHandled: true,
    mode,
    targetPath: customPath ? path.resolve(String(customPath)) : (targetPath || null),
    cdpPort: options.port ? Number(options.port) : null,
    registerAutostart: options.registerAutostart !== false,
    lastUpdated: new Date().toISOString()
  };
  saveModulesConfig(cfg, { stateDir });

  let autostartRes = { ok: false, action: 'skipped', supported: false };
  if (platform === 'win32') {
    ensureWindowsNotificationAppId({ platform, _execFileSync: options._execFileSync });
  }
  if (options.registerAutostart !== false) {
    let winSilent = null;
    if (platform === 'win32') {
      winSilent = ensureWindowsSilentLauncher({
        stateDir,
        nodePath: effectiveNodePath,
        cliPath: runtime.cliPath,
        targetPath: cfg.modules.hostGuard.targetPath,
        port: cfg.modules.hostGuard.cdpPort,
        liveOnly
      });
    }
    autostartRes = await enableAutostart({
      platform,
      homeDir: options.homeDir,
      exec: options.exec,
      nodePath: effectiveNodePath,
      scriptPath: runtime.cliPath,
      port: cfg.modules.hostGuard.cdpPort || undefined,
      persistent: true,
      noLaunch: true,
      silent: true,
      liveOnly,
      customPath: cfg.modules.hostGuard.targetPath || undefined,
      stateDir: options.stateDir ? stateDir : undefined,
      windowsCommandOverride: winSilent ? winSilent.runCommand : undefined,
      force: true
    });
  }

  let daemonSpawn = { ok: false, pid: null, skipped: true };
  const targetPaths = getTargetGuardPaths(stateDir, targetKey);
  fs.mkdirSync(targetPaths.targetDir, { recursive: true });
  let spawnMutex = null;
  try {
    if (options.spawnDaemon !== false) {
      spawnMutex = acquireFileLock(path.join(targetPaths.targetDir, 'guard-spawn'), DEFAULT_GUARD_SPAWN_LOCK_TIMEOUT_MS, {
        emptyGraceMs: 1500,
        maxStaleMs: 60000
      });
    }
    const existingLock = readTargetGuardLock(stateDir, targetKey);
    const alreadyAlive = Boolean(existingLock && isPidAlive(existingLock.pid));
    if (options.spawnDaemon !== false && (!alreadyAlive || options.restartDaemon === true)) {
      if (alreadyAlive && options.restartDaemon === true && existingLock.pid !== process.pid) {
        await stopPidGracefully(existingLock.pid, 2000);
        releaseTargetGuardLock(stateDir, targetKey, existingLock.pid, existingLock.instanceToken);
      }
      const inTestWithoutHook = isTestEnvironment() && typeof options._spawnDaemon !== 'function';
      if (!inTestWithoutHook) {
        daemonSpawn = spawnPersistentGuardDaemon({
          stateDir,
          platform,
          sourceDir: options.sourceDir || DEFAULT_SOURCE_ROOT,
          nodePath: effectiveNodePath,
          targetKey,
          targetPath: cfg.modules.hostGuard.targetPath,
          port: cfg.modules.hostGuard.cdpPort,
          liveOnly,
          restartDaemon: options.restartDaemon === true,
          useWmi: options.useWmi,
          _spawnDaemon: options._spawnDaemon
        });
        if (
          daemonSpawn.ok
          && !daemonSpawn.alreadyRunning
          && typeof options._spawnDaemon !== 'function'
          && options.verifyDaemonStartup !== false
          && !isTestEnvironment()
        ) {
          const deadline = Date.now() + Math.max(400, Number(options.startupVerifyTimeoutMs || 1800));
          let verifiedPid = null;
          while (Date.now() < deadline) {
            const lk = readTargetGuardLock(stateDir, targetKey);
            if (lk && lk.pid && isPidAlive(lk.pid)) {
              verifiedPid = lk.pid;
              break;
            }
            await new Promise(r => setTimeout(r, 120));
          }
          if (verifiedPid) {
            daemonSpawn.pid = verifiedPid;
            daemonSpawn.verified = true;
          } else if (daemonSpawn.pid && isPidAlive(daemonSpawn.pid)) {
            daemonSpawn.verified = true;
          } else {
            daemonSpawn.ok = false;
            daemonSpawn.verified = false;
            daemonSpawn.error = '守护进程启动后立即退出，未写入活跃锁文件';
          }
        }
      }
    } else if (alreadyAlive) {
      daemonSpawn = { ok: true, pid: existingLock.pid, alreadyRunning: true };
    }
  } finally {
    if (spawnMutex) spawnMutex.release();
  }

  const startFailed = options.spawnDaemon !== false && daemonSpawn.skipped !== true && daemonSpawn.ok === false;
  writeTargetGuardState(stateDir, targetKey, {
    targetPath,
    targetSource: resolved.source || 'not_found',
    status: startFailed ? 'recovery_failed' : 'healthy',
    waitingReason: startFailed ? 'daemon_start_failed' : null,
    lastError: startFailed ? (daemonSpawn.error || '守护进程未能稳定驻留') : null,
    ...(daemonSpawn.pid && !startFailed ? { daemonPid: daemonSpawn.pid } : { daemonPid: null })
  });
  appendGuardDiagnosticLog(stateDir, {
    event: startFailed ? 'guard_daemon_start_failed' : 'guard_enabled',
    targetKey,
    status: startFailed ? 'recovery_failed' : 'enabled',
    action: autostartRes.action || 'enabled',
    detail: `mode=${mode}, stableRuntime=${runtime.isStableRuntime}, runtimeKind=${daemonSpawn.runtimeKind || (isElectronExecutable(effectiveNodePath) ? 'electron_fallback' : 'standalone_node')}, node=${path.basename(effectiveNodePath)}`
  });

  return {
    ok: !startFailed,
    action: startFailed ? 'daemon_start_failed' : 'enabled',
    ...(startFailed ? { error: daemonSpawn.error || '守护进程未能稳定驻留' } : {}),
    runtime,
    autostart: autostartRes,
    daemon: daemonSpawn,
    overview: getHostGuardOverview({ ...options, stateDir, asarPath: targetPath || customPath })
  };
}

async function disableHostGuard(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  if (
    process.env.AG_METER_TEST_MODE === '1' &&
    options.allowNonIsolatedInTest !== true &&
    !isIsolatedTestPath(stateDir)
  ) {
    throw new Error(`测试模式禁止在非隔离目录停用常驻守护: ${stateDir}`);
  }
  const platform = options.platform || process.platform;
  const isNativePlugin = Boolean(options.isNativePlugin);
  const cfg = loadModulesConfig({ stateDir, platform });
  const prevTargetPath = options.asarPath || options.customPath || options.path || cfg?.modules?.hostGuard?.targetPath || null;
  const preservePreference = options.preservePreference === true;
  const resetToPluginDefault = Boolean(
    options.resetToPluginDefault === true
    || (isNativePlugin && (options.reason === 'native_sidecar_takeover' || options.reason === 'native_plugin_managed'))
  );

  if (!preservePreference) {
    if (resetToPluginDefault) {
      cfg.modules.hostGuard = {
        ...(cfg.modules.hostGuard || {}),
        enabled: false,
        preference: 'default',
        disabledBy: null,
        legacyPromptHandled: true,
        lastUpdated: new Date().toISOString()
      };
    } else {
      cfg.modules.hostGuard = {
        ...(cfg.modules.hostGuard || {}),
        enabled: false,
        preference: 'disabled',
        disabledBy: 'user',
        legacyPromptHandled: true,
        lastUpdated: new Date().toISOString()
      };
    }
    saveModulesConfig(cfg, { stateDir });
  }

  let autostartRes = { ok: true, action: 'skipped' };
  if (options.unregisterAutostart !== false) {
    autostartRes = await disableAutostart({
      platform,
      homeDir: options.homeDir,
      exec: options.exec
    });
  }

  const vbsRemoved = platform === 'win32' ? removeWindowsSilentLauncher({ stateDir }) : false;
  if (platform === 'win32' && (preservePreference || options.unregisterNotificationAppId !== false)) {
    removeWindowsNotificationAppId({ platform, _execFileSync: options._execFileSync });
  }

  const stoppedPids = [];
  const targetsDir = path.join(stateDir, 'targets');
  if (fs.existsSync(targetsDir)) {
    try {
      for (const entry of fs.readdirSync(targetsDir)) {
        const lock = readTargetGuardLock(stateDir, entry);
        if (lock && lock.pid && lock.pid !== process.pid && isPidAlive(lock.pid)) {
          await stopPidGracefully(lock.pid, 2000);
          stoppedPids.push(lock.pid);
        }
        const lp = path.join(targetsDir, entry, 'guard.lock');
        try { if (fs.existsSync(lp)) fs.unlinkSync(lp); } catch {}
      }
    } catch {}
  }

  let watchStopRes = null;
  if (options.stopDaemon !== false) {
    try {
      const cli = requireCliModule();
      watchStopRes = await cli.stopWatchDaemon({ stateDir });
    } catch {}
  }

  const targetKey = prevTargetPath ? computeAsarTargetKey(prevTargetPath) : 'default';
  const waitingReason = preservePreference
    ? (options.reason || 'uninstalled_by_user')
    : (options.reason || 'disabled_by_user');
  writeTargetGuardState(stateDir, targetKey, {
    status: isNativePlugin ? 'official_plugin_managed' : 'disabled',
    waitingReason,
    daemonPid: null
  });
  appendGuardDiagnosticLog(stateDir, {
    event: preservePreference ? 'guard_stopped_for_uninstall' : 'guard_disabled',
    targetKey,
    status: isNativePlugin ? 'official_plugin_managed' : 'disabled',
    reason: waitingReason,
    detail: `stoppedPids=${stoppedPids.join(',') || 'none'}, vbsRemoved=${vbsRemoved}, preservePreference=${preservePreference}, isNativePlugin=${isNativePlugin}, resetToPluginDefault=${resetToPluginDefault}`
  });

  return {
    ok: true,
    action: preservePreference ? 'stopped_for_uninstall' : 'disabled',
    preservePreference,
    autostart: autostartRes,
    vbsRemoved,
    stoppedPids,
    watchStop: watchStopRes,
    overview: getHostGuardOverview({ ...options, stateDir, asarPath: prevTargetPath, isNativePlugin })
  };
}

async function stopHostGuardForUninstall(options = {}) {
  return disableHostGuard({
    ...options,
    preservePreference: true,
    reason: options.reason || 'uninstalled_by_user'
  });
}

async function stopHostGuardDaemon(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const resolvedAsarPath = opts.asarPath || opts.customPath || opts.path;
  const effectivePlatform = opts.platform || process.platform;
  const skipUnmockedAutostartInTest = isTestEnvironment()
    && opts.unregisterAutostart === undefined
    && (
      (effectivePlatform === 'win32' && typeof opts.exec !== 'function')
      || (effectivePlatform === 'darwin' && (!opts.homeDir || !isIsolatedTestPath(opts.homeDir)))
    );
  return stopHostGuardForUninstall({
    ...opts,
    ...(resolvedAsarPath !== undefined ? { asarPath: resolvedAsarPath } : {}),
    ...(skipUnmockedAutostartInTest ? { unregisterAutostart: false } : {})
  });
}

async function refreshHostGuardAfterUpgrade(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const platform = options.platform || process.platform;
  const cfg = loadModulesConfig({ stateDir, platform });
  const guardCfg = cfg?.modules?.hostGuard || null;
  const nativePolicy = resolveNativePluginGuardPolicy(stateDir, platform, guardCfg, options);
  const pref = resolveHostGuardPreference(guardCfg, {
    platform,
    isNativePlugin: nativePolicy.isNativePlugin,
    dualCoexistGuarded: nativePolicy.dualCoexistGuarded
  });
  if (!pref.effectiveEnabled) {
    return {
      ok: true,
      action: 'skipped_not_enabled',
      reason: nativePolicy.managedOnlyByNativePlugin
        ? 'managed_by_official_plugin'
        : (pref.legacyPromptNeeded ? 'legacy_ambiguous_prompt_needed' : (pref.disabledBy === 'user' ? 'disabled_by_user' : 'platform_default_off')),
      preference: pref.preference,
      ...(nativePolicy.managedOnlyByNativePlugin ? { nativePluginMode: true } : {})
    };
  }
  return enableHostGuard({
    ...options,
    stateDir,
    platform,
    sourceDir: options.sourceDir || DEFAULT_SOURCE_ROOT,
    asarPath: options.asarPath || cfg.modules.hostGuard.targetPath || undefined,
    port: options.port || cfg.modules.hostGuard.cdpPort || undefined,
    liveOnly: cfg.modules.hostGuard.mode === 'live-only',
    preserveDefaultPreference: pref.preference === 'default',
    registerAutostart: options.registerAutostart !== undefined
      ? options.registerAutostart
      : (cfg.modules.hostGuard.registerAutostart !== false),
    restartDaemon: true
  });
}

async function refreshActiveTargetGuardAfterInstall(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const platform = options.platform || process.platform;
  const targetPath = options.asarPath || options.targetPath ? path.resolve(String(options.asarPath || options.targetPath)) : null;
  const targetKey = options.targetKey || (targetPath ? computeAsarTargetKey(targetPath) : 'default');
  const sourceDir = options.sourceDir ? path.resolve(String(options.sourceDir)) : DEFAULT_SOURCE_ROOT;
  const cfg = loadModulesConfig({ stateDir, platform });
  const guardCfg = cfg?.modules?.hostGuard || null;
  const nativePolicy = resolveNativePluginGuardPolicy(stateDir, platform, guardCfg, options);
  const pref = resolveHostGuardPreference(guardCfg, {
    platform,
    isNativePlugin: nativePolicy.isNativePlugin,
    dualCoexistGuarded: nativePolicy.dualCoexistGuarded
  });

  ensureStableGuardRuntime({ stateDir, sourceDir, version: options.meterVersion || PROJECT_VERSION, skipSync: options.skipRuntimeSync === true });
  syncGuardStateAfterInstall({
    stateDir,
    targetKey,
    targetPath,
    hostVersion: options.hostVersion,
    meterVersion: options.meterVersion || PROJECT_VERSION,
    asarSha256: options.asarSha256 || options.patchedSha256,
    diskRendererBuildId: options.diskRendererBuildId
  });

  if (pref.effectiveEnabled) {
    const inTestMode = isTestEnvironment();
    const effectiveRegisterAutostart = options.registerAutostart !== undefined
      ? options.registerAutostart
      : (inTestMode && typeof options.exec !== 'function' ? false : undefined);
    try {
      const res = await refreshHostGuardAfterUpgrade({
        stateDir,
        platform,
        sourceDir,
        asarPath: targetPath || undefined,
        port: options.port,
        homeDir: options.homeDir,
        isNativePlugin: options.isNativePlugin,
        pluginDir: options.pluginDir,
        configPath: options.configPath,
        detectNativePlugin: options.detectNativePlugin,
        exec: options.exec,
        nodePath: options.nodePath,
        registerAutostart: effectiveRegisterAutostart,
        spawnDaemon: options.spawnDaemon,
        verifyDaemonStartup: options.verifyDaemonStartup,
        allowNonIsolatedInTest: options.allowNonIsolatedInTest,
        skipRuntimeSync: true,
        _spawnDaemon: options._spawnDaemon
      });
      return {
        ok: Boolean(res?.ok),
        mode: 'host_guard_enabled',
        refreshed: Boolean(res?.ok),
        ...(res?.error ? { error: res.error } : {}),
        detail: res
      };
    } catch (err) {
      const errMsg = err?.message || String(err);
      appendGuardDiagnosticLog(stateDir, {
        event: 'guard_refresh_after_install_failed',
        targetKey,
        hostVersion: options.hostVersion || null,
        status: 'recovery_failed',
        reason: errMsg
      });
      return {
        ok: false,
        mode: 'host_guard_enabled',
        refreshed: false,
        error: errMsg
      };
    }
  }

  if (nativePolicy.managedOnlyByNativePlugin && !nativePolicy.hasDesktopAsarTarget) {
    return {
      ok: true,
      mode: 'none',
      refreshed: false,
      reason: 'managed_by_official_plugin',
      nativePluginMode: true
    };
  }

  const lock = readTargetGuardLock(stateDir, targetKey);
  if (!lock || !lock.pid || lock.pid === process.pid || !isPidAlive(lock.pid)) {
    return { ok: true, mode: 'none', refreshed: false, reason: 'no_active_target_daemon' };
  }

  const inTestWithoutHook = isTestEnvironment() && typeof options._spawnDaemon !== 'function' && options.allowRealDaemonRestartInTest !== true;
  if (inTestWithoutHook) {
    return { ok: true, mode: 'manual_watch_detected', refreshed: false, skippedInTest: true, previousPid: lock.pid };
  }

  await stopPidGracefully(lock.pid, 2000);
  releaseTargetGuardLock(stateDir, targetKey, lock.pid);

  const spawned = spawnPersistentGuardDaemon({
    stateDir,
    platform: options.platform || process.platform,
    sourceDir,
    targetPath: lock.targetPath || targetPath || undefined,
    port: options.port || undefined,
    liveOnly: lock.mode === 'live-only',
    _spawnDaemon: options._spawnDaemon
  });
  appendGuardDiagnosticLog(stateDir, {
    event: 'install_restarted_active_guard_daemon',
    targetKey,
    hostVersion: options.hostVersion || null,
    status: spawned.ok ? 'healthy' : 'recovery_failed',
    action: 'restart_daemon_with_new_runtime',
    detail: `prevPid=${lock.pid}, newPid=${spawned.pid || 'none'}`
  });
  return { ok: Boolean(spawned.ok), mode: 'manual_watch_restarted', refreshed: true, previousPid: lock.pid, daemon: spawned };
}

async function ensureHostGuardSelfHealOnStartup(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  if (
    options.allowIsolatedTest !== true
    && !options.stateDir
    && isIsolatedTestPath(stateDir)
  ) {
    return {
      ok: true,
      action: 'skipped_isolated_test',
      stateDir
    };
  }
  const platform = options.platform || process.platform;
  const cfg = loadModulesConfig({ stateDir, platform });
  const guardCfg = cfg?.modules?.hostGuard || null;
  const nativePolicy = resolveNativePluginGuardPolicy(stateDir, platform, guardCfg, options);
  if (nativePolicy.managedOnlyByNativePlugin) {
    return {
      ok: true,
      action: 'skipped_native_plugin_managed',
      nativePluginMode: true
    };
  }
  cleanupStaleRecoveryTempFiles({
    stateDir,
    maxAgeMs: options.staleTempMaxAgeMs
  });
  const pref = resolveHostGuardPreference(guardCfg, {
    platform,
    isNativePlugin: nativePolicy.isNativePlugin,
    dualCoexistGuarded: nativePolicy.dualCoexistGuarded
  });
  if (!pref.effectiveEnabled) {
    return {
      ok: true,
      action: 'skipped_disabled',
      preference: pref.preference,
      disabledBy: pref.disabledBy
    };
  }

  const customPath = options.asarPath || options.path || guardCfg?.targetPath || null;
  const resolved = resolveAsarTarget(customPath, {
    stateDir,
    platform,
    homeDir: options.homeDir,
    localAppData: options.localAppData,
    programFiles: options.programFiles,
    extraCandidates: options.extraCandidates,
    env: options.env
  });
  const targetPath = resolved?.asarPath || (customPath ? path.resolve(String(customPath)) : null);
  const targetKey = resolved?.targetKey || (targetPath ? computeAsarTargetKey(targetPath) : 'default');

  const lock = readTargetGuardLock(stateDir, targetKey);
  const lockAlive = Boolean(lock && isPidAlive(lock.pid));
  const rawWatchPid = readFallbackWatchPid(stateDir);
  const watchAlive = Boolean(rawWatchPid && isPidAlive(rawWatchPid));
  const daemonRunning = lockAlive || watchAlive;

  const vbsInfo = platform === 'win32'
    ? inspectWindowsSilentLauncher({ stateDir, targetPath, _existsSync: options._existsSync })
    : { exists: true, nodeExists: true, nodeIsVolatile: false, cliExists: true, hasProperQuotes: true };
  const vbsHealthy = platform !== 'win32'
    || (vbsInfo.exists && vbsInfo.nodeExists && !vbsInfo.nodeIsVolatile && vbsInfo.cliExists && vbsInfo.hasProperQuotes);

  if (daemonRunning && vbsHealthy) {
    return {
      ok: true,
      action: 'healthy_already_running',
      daemonPid: lockAlive ? lock.pid : rawWatchPid,
      targetKey
    };
  }

  const healReasons = [];
  if (!daemonRunning) healReasons.push('daemon_not_running');
  if (!vbsHealthy) {
    if (!vbsInfo.exists) healReasons.push('vbs_missing');
    if (!vbsInfo.nodeExists) healReasons.push('vbs_node_missing');
    if (vbsInfo.nodeIsVolatile) healReasons.push('vbs_node_volatile_cache');
    if (!vbsInfo.cliExists) healReasons.push('vbs_cli_missing');
    if (!vbsInfo.hasProperQuotes) healReasons.push('vbs_quotes_missing');
  }

  const res = await enableHostGuard({
    ...options,
    stateDir,
    platform,
    asarPath: targetPath || undefined,
    preserveDefaultPreference: pref.preference === 'default',
    registerAutostart: guardCfg?.registerAutostart !== false,
    restartDaemon: !daemonRunning || vbsInfo.nodeIsVolatile
  });
  appendGuardDiagnosticLog(stateDir, {
    event: 'startup_self_heal_guard',
    targetKey,
    status: res.ok ? 'healthy' : 'recovery_failed',
    action: 'healed',
    reason: healReasons.join(',') || 'self_heal',
    detail: `daemonPid=${res.daemon?.pid || 'none'}, node=${res.runtime?.cliPath ? 'ok' : 'fallback'}`
  });
  return {
    ok: Boolean(res.ok),
    action: 'healed',
    reasons: healReasons,
    result: res
  };
}

module.exports = {
  SUPPORTED_NOTIFICATION_LANGS,
  GUARD_NOTIFICATION_LOCALES,
  WINDOWS_SILENT_LAUNCHER_NAME,
  WINDOWS_TOAST_AUMID,
  WINDOWS_TOAST_DISPLAY_NAME,
  WINDOWS_TOAST_REG_KEY,
  OFFICIAL_PLUGIN_NAME,
  LEGACY_OFFICIAL_PLUGIN_NAME,
  resolveSelfPluginName,
  readActiveDesktopAsarInstallation,
  isDualCoexistGuardedActive,
  isNativePluginModeActive,
  resolveHostGuardPreference,
  isWindowsHostInstallerImageName,
  checkHostInstallerRunning,
  isHostInstallerRunning,
  normalizeNotificationLang,
  readPanelLanguageFromDisk,
  resolveNotificationLanguage,
  formatGuardNotification,
  ensureWindowsNotificationAppId,
  removeWindowsNotificationAppId,
  sendSystemNotification,
  parseJsoncText,
  quoteWin32Argv,
  quoteWinPathArg,
  readOfficialPluginEnabledState,
  syncGuardStateAfterInstall,
  refreshActiveTargetGuardAfterInstall,
  getGuardLogPath,
  getGuardIndexPath,
  getTargetGuardPaths,
  appendGuardDiagnosticLog,
  readTargetGuardState,
  writeTargetGuardState,
  hasAutoRestartedForVersion,
  markAutoRestartedForVersion,
  atomicWriteTextFileSync,
  atomicWriteJsonFileSync,
  readTargetGuardLock,
  acquireTargetGuardLock,
  writeTargetGuardLock,
  releaseTargetGuardLock,
  ensureStableGuardRuntime,
  ensureStableGuardNodePath,
  buildVbsStringExpr,
  inspectWindowsSilentLauncher,
  ensureWindowsSilentLauncher,
  removeWindowsSilentLauncher,
  ensureHostGuardSelfHealOnStartup,
  createGuardTracker,
  evaluateGuardTick,
  spawnPersistentGuardDaemon,
  getHostGuardOverview,
  enableHostGuard,
  disableHostGuard,
  stopHostGuardForUninstall,
  stopHostGuardDaemon,
  refreshHostGuardAfterUpgrade
};
