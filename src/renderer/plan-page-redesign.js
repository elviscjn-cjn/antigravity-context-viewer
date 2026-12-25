(function initPlanPageRedesignModule(globalRoot) {
  'use strict';

  const PLAN_REDESIGN_STYLE_ID = 'ag-plan-page-redesign-styles';

  const PLAN_REDESIGN_I18N = {
    'zh-CN': {
      groups: {
        all: '全部',
        hot: '常用',
        asia: '亚洲',
        europe: '欧洲',
        americas: '美洲',
        oceania: '大洋洲',
        mea: '中东与非洲'
      },
      wheelTitleAccount: '选择账号所在地区 · 独立记录',
      wheelTitleCountry: '选择订阅国家 · 联动右上角价格',
      wheelTitleCurrency: '选择订阅币种',
      wheelHintAccount: '仅改账号归属 · 不影响右上角价格',
      wheelHintBilling: '确认后联动更新右上角价格',
      wheelSearchPlaceholder: '搜索国家、英文名、ISO 代码或币种...',
      wheelEmpty: '未找到匹配项',
      wheelCountUnit: '项',
      wheelCancel: '取消',
      wheelConfirm: '确认选择',
      wheelCloseAria: '关闭选择器',
      wheelAccountIndependentSub: '账号归属独立 · 不联动右上角价格',
      wheelAccountIndependentTag: '账区独立',
      crossRegionBadge: '跨区独立 · 计费以订阅国家为准',
      indepCurrencyBadge: '独立币种',
      freeBadgeSuffix: '免费',
      freeDetailSuffix: '免费基础档',
      perMonth: '/月',
      tierUnsetRange: '待选档位',
      priceInlineEditTip: '自定义实付模式下点击可直接编辑实付金额',
      multiplierLabel: '额度倍率',
      multiplierUnset: '5x–20x 待选',
      sourceHostLive: '宿主实报',
      sourcePlanEst: '套餐估算',
      sourceUserPaid: '用户实付',
      sourcePresetPrice: '官方定价',
      sourceOfficialRef: '官方参考价',
      sourceFree: '免费',
      sourceTierUnset: '待选档位',
      tierDropdownAria: '套餐档位列表',
      tierAutoTitle: '自动检测',
      tierAutoSub: '跟随宿主实报档位',
      tierSubQuota: '{mult} 额度 · {material}',
      tierUnsetSub: '待选 5x 或 20x 档位',
      materials: {
        free: '哑光石墨钛灰',
        plus: '轻靛蓝微光',
        pro: '电光蓝紫渐变',
        ultra5: '18K 拉丝白金',
        ultra20: '珠宝流光彩金',
        ultra: '待选 Ultra 材质'
      },
      animLabel: '价格胶囊动效',
      animSlot: '滚轮老虎机',
      animFocus: '对焦虚化',
      animCount: '数字计数',
      deltaLabel: '显示涨跌差价浮标',
      platinumLabel: '5x 白金调性',
      platinumWarm18k: '18K 暖白金',
      platinumPt950: 'PT950 珍珠铂',
      platinumChampagne: '锻打香槟铂',
      goldLabel: '20x 彩金预设',
      goldRose: '玫瑰流彩金',
      goldChampagne: '香槟极光金',
      goldNeon: '霓虹钛彩金',
      appearanceTitle: '材质与价格动效偏好',
      autoLabel: '未设置 / 自动'
    },
    'zh-TW': {
      groups: {
        all: '全部',
        hot: '常用',
        asia: '亞洲',
        europe: '歐洲',
        americas: '美洲',
        oceania: '大洋洲',
        mea: '中東與非洲'
      },
      wheelTitleAccount: '選擇帳號所在地區 · 獨立記錄',
      wheelTitleCountry: '選擇訂閱國家 · 聯動右上角價格',
      wheelTitleCurrency: '選擇訂閱幣別',
      wheelHintAccount: '僅改帳號歸屬 · 不影響右上角價格',
      wheelHintBilling: '確認後聯動更新右上角價格',
      wheelSearchPlaceholder: '搜尋國家、英文名、ISO 代碼或幣別...',
      wheelEmpty: '找不到符合項目',
      wheelCountUnit: '項',
      wheelCancel: '取消',
      wheelConfirm: '確認選擇',
      wheelCloseAria: '關閉選擇器',
      wheelAccountIndependentSub: '帳號歸屬獨立 · 不聯動右上角價格',
      wheelAccountIndependentTag: '帳區獨立',
      crossRegionBadge: '跨區獨立 · 計費以訂閱國家為準',
      indepCurrencyBadge: '獨立幣別',
      freeBadgeSuffix: '免費',
      freeDetailSuffix: '免費基礎檔',
      perMonth: '/月',
      tierUnsetRange: '待選檔位',
      priceInlineEditTip: '自訂實付模式下點擊可直接編輯實付金額',
      multiplierLabel: '額度倍率',
      multiplierUnset: '5x–20x 待選',
      sourceHostLive: '宿主實報',
      sourcePlanEst: '方案估算',
      sourceUserPaid: '用戶實付',
      sourcePresetPrice: '官方定價',
      sourceOfficialRef: '官方參考價',
      sourceFree: '免費',
      sourceTierUnset: '待選檔位',
      tierDropdownAria: '方案檔位列表',
      tierAutoTitle: '自動檢測',
      tierAutoSub: '跟隨宿主實報檔位',
      tierSubQuota: '{mult} 額度 · {material}',
      tierUnsetSub: '待選 5x 或 20x 檔位',
      materials: {
        free: '霧面石墨鈦灰',
        plus: '輕靛藍微光',
        pro: '電光藍紫漸層',
        ultra5: '18K 拉絲白金',
        ultra20: '珠寶流光彩金',
        ultra: '待選 Ultra 材質'
      },
      animLabel: '價格膠囊動效',
      animSlot: '滾輪老虎機',
      animFocus: '對焦虛化',
      animCount: '數字計數',
      deltaLabel: '顯示漲跌差價浮標',
      platinumLabel: '5x 白金調性',
      platinumWarm18k: '18K 暖白金',
      platinumPt950: 'PT950 珍珠鉑',
      platinumChampagne: '鍛打香檳鉑',
      goldLabel: '20x 彩金預設',
      goldRose: '玫瑰流彩金',
      goldChampagne: '香檳極光金',
      goldNeon: '霓虹鈦彩金',
      appearanceTitle: '材質與價格動效偏好',
      autoLabel: '未設定 / 自動'
    },
    en: {
      groups: {
        all: 'All',
        hot: 'Popular',
        asia: 'Asia',
        europe: 'Europe',
        americas: 'Americas',
        oceania: 'Oceania',
        mea: 'MEA'
      },
      wheelTitleAccount: 'Select Account Region · Independent',
      wheelTitleCountry: 'Select Billing Country · Updates Price',
      wheelTitleCurrency: 'Select Billing Currency',
      wheelHintAccount: 'Account region only · top price stays unchanged',
      wheelHintBilling: 'Updates top-right price on confirm',
      wheelSearchPlaceholder: 'Search country, English name, ISO code or currency...',
      wheelEmpty: 'No matching items',
      wheelCountUnit: 'items',
      wheelCancel: 'Cancel',
      wheelConfirm: 'Confirm',
      wheelCloseAria: 'Close picker',
      wheelAccountIndependentSub: 'Account region independent · does not change price',
      wheelAccountIndependentTag: 'Independent',
      crossRegionBadge: 'Cross-region · billed by subscription country',
      indepCurrencyBadge: 'Custom currency',
      freeBadgeSuffix: 'Free',
      freeDetailSuffix: 'Free base tier',
      perMonth: '/mo',
      tierUnsetRange: 'Tier unset',
      priceInlineEditTip: 'Click to edit actual paid amount inline in Custom mode',
      multiplierLabel: 'Quota Multiplier',
      multiplierUnset: '5x–20x unset',
      sourceHostLive: 'Host live',
      sourcePlanEst: 'Plan estimate',
      sourceUserPaid: 'Paid',
      sourcePresetPrice: 'Official price',
      sourceOfficialRef: 'Official ref',
      sourceFree: 'Free',
      sourceTierUnset: 'Tier unset',
      tierDropdownAria: 'Plan tiers',
      tierAutoTitle: 'Auto-detect',
      tierAutoSub: 'Follow host reported tier',
      tierSubQuota: '{mult} quota · {material}',
      tierUnsetSub: 'Choose 5x or 20x tier',
      materials: {
        free: 'Matte Graphite',
        plus: 'Soft Indigo',
        pro: 'Electric Blue Violet',
        ultra5: '18K Brushed White Gold',
        ultra20: 'Iridescent Jewel Gold',
        ultra: 'Ultra Tier Unset'
      },
      animLabel: 'Price Capsule Motion',
      animSlot: 'Slot Reel',
      animFocus: 'Focus Blur',
      animCount: 'Count Roll',
      deltaLabel: 'Show delta badge',
      platinumLabel: '5x White Gold Finish',
      platinumWarm18k: '18K Warm White',
      platinumPt950: 'PT950 Pearl',
      platinumChampagne: 'Champagne Pt',
      goldLabel: '20x Iridescent Finish',
      goldRose: 'Rose Prismatic',
      goldChampagne: 'Champagne Aurora',
      goldNeon: 'Neon Titanium',
      appearanceTitle: 'Material & Price Motion Preferences',
      autoLabel: 'Unset / Auto'
    }
  };

  function getPlanRedesignCopy(lang) {
    const norm = (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function')
      ? globalThis.__AG_NORMALIZE_PANEL_LANG__(lang || 'zh-CN')
      : String(lang || 'zh-CN');
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
      return globalThis.__AG_LOCALIZE_DICT__(norm, PLAN_REDESIGN_I18N, 'planRedesign');
    }
    if (norm === 'zh-CN' || norm === 'zh-TW' || norm === 'en') return PLAN_REDESIGN_I18N[norm];
    if (/^zh[-_](tw|hk|mo|hant)/i.test(norm)) return PLAN_REDESIGN_I18N['zh-TW'];
    if (/^zh/i.test(norm)) return PLAN_REDESIGN_I18N['zh-CN'];
    return PLAN_REDESIGN_I18N.en;
  }

  const RAW_GLOBAL_REGIONS = [
    ['AUTO', '未设置 / 自动', '未設定 / 自動', 'Auto Detect', 'hot', 1, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['US', '美国', '美國', 'United States', 'americas', 1, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['TW', '中国台湾', '中國台灣', 'Taiwan', 'asia', 1, 'TWD', 'NT$', '新台币', '新台幣', 'New Taiwan Dollar'],
    ['TR', '土耳其', '土耳其', 'Turkey', 'europe', 1, 'TRY', '₺', '土耳其里拉', '土耳其里拉', 'Turkish Lira'],
    ['JP', '日本', '日本', 'Japan', 'asia', 1, 'JPY', '¥', '日元', '日圓', 'Japanese Yen'],
    ['KR', '韩国', '韓國', 'South Korea', 'asia', 1, 'KRW', '₩', '韩元', '韓元', 'Korean Won'],
    ['HK', '中国香港', '中國香港', 'Hong Kong', 'asia', 1, 'HKD', 'HK$', '港元', '港幣', 'Hong Kong Dollar'],
    ['SG', '新加坡', '新加坡', 'Singapore', 'asia', 1, 'SGD', 'S$', '新加坡元', '新幣', 'Singapore Dollar'],
    ['GB', '英国', '英國', 'United Kingdom', 'europe', 1, 'GBP', '£', '英镑', '英鎊', 'British Pound'],
    ['EU', '欧洲', '歐洲', 'Europe', 'europe', 1, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['DE', '德国', '德國', 'Germany', 'europe', 1, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['FR', '法国', '法國', 'France', 'europe', 1, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['IN', '印度', '印度', 'India', 'asia', 1, 'INR', '₹', '印度卢比', '印度盧比', 'Indian Rupee'],
    ['NG', '尼日利亚', '奈及利亞', 'Nigeria', 'mea', 1, 'NGN', '₦', '尼日利亚奈拉', '奈及利亞奈拉', 'Nigerian Naira'],
    ['PK', '巴基斯坦', '巴基斯坦', 'Pakistan', 'asia', 1, 'PKR', '₨ ', '巴基斯坦卢比', '巴基斯坦盧比', 'Pakistani Rupee'],
    ['AR', '阿根廷', '阿根廷', 'Argentina', 'americas', 1, 'ARS', '$', '阿根廷比索', '阿根廷披索', 'Argentine Peso'],
    ['BR', '巴西', '巴西', 'Brazil', 'americas', 1, 'BRL', 'R$', '巴西雷亚尔', '巴西雷亞爾', 'Brazilian Real'],
    ['CA', '加拿大', '加拿大', 'Canada', 'americas', 1, 'CAD', 'CA$', '加拿大元', '加幣', 'Canadian Dollar'],
    ['AU', '澳大利亚', '澳洲', 'Australia', 'oceania', 1, 'AUD', 'AU$', '澳大利亚元', '澳元', 'Australian Dollar'],
    ['CN', '中国大陆', '中國大陸', 'China Mainland', 'asia', 1, 'CNY', '¥', '人民币', '人民幣', 'Chinese Yuan'],
    ['ID', '印度尼西亚', '印度尼西亞', 'Indonesia', 'asia', 0, 'IDR', 'Rp ', '印尼盾', '印尼盾', 'Indonesian Rupiah'],
    ['TH', '泰国', '泰國', 'Thailand', 'asia', 0, 'THB', '฿', '泰铢', '泰銖', 'Thai Baht'],
    ['VN', '越南', '越南', 'Vietnam', 'asia', 0, 'VND', '₫', '越南盾', '越南盾', 'Vietnamese Dong'],
    ['MY', '马来西亚', '馬來西亞', 'Malaysia', 'asia', 0, 'MYR', 'RM ', '马来西亚林吉特', '馬來西亞令吉', 'Malaysian Ringgit'],
    ['PH', '菲律宾', '菲律賓', 'Philippines', 'asia', 0, 'PHP', '₱', '菲律宾比索', '菲律賓披索', 'Philippine Peso'],
    ['MO', '中国澳门', '中國澳門', 'Macao', 'asia', 0, 'HKD', 'HK$', '港元', '港幣', 'Hong Kong Dollar'],
    ['BD', '孟加拉国', '孟加拉', 'Bangladesh', 'asia', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['LK', '斯里兰卡', '斯里蘭卡', 'Sri Lanka', 'asia', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['NP', '尼泊尔', '尼泊爾', 'Nepal', 'asia', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['KH', '柬埔寨', '柬埔寨', 'Cambodia', 'asia', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['LA', '老挝', '寮國', 'Laos', 'asia', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['MM', '缅甸', '緬甸', 'Myanmar', 'asia', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['MN', '蒙古', '蒙古', 'Mongolia', 'asia', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['KZ', '哈萨克斯坦', '哈薩克', 'Kazakhstan', 'asia', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['UZ', '乌兹别克斯坦', '烏茲別克', 'Uzbekistan', 'asia', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['BN', '文莱', '汶萊', 'Brunei', 'asia', 0, 'SGD', 'S$', '新加坡元', '新幣', 'Singapore Dollar'],
    ['MV', '马尔代夫', '馬爾地夫', 'Maldives', 'asia', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['BT', '不丹', '不丹', 'Bhutan', 'asia', 0, 'INR', '₹', '印度卢比', '印度盧比', 'Indian Rupee'],
    ['KG', '吉尔吉斯斯坦', '吉爾吉斯', 'Kyrgyzstan', 'asia', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['AM', '亚美尼亚', '亞美尼亞', 'Armenia', 'asia', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['GE', '格鲁吉亚', '喬治亞', 'Georgia', 'asia', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['AZ', '阿塞拜疆', '亞塞拜然', 'Azerbaijan', 'asia', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['NL', '荷兰', '荷蘭', 'Netherlands', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['CH', '瑞士', '瑞士', 'Switzerland', 'europe', 0, 'CHF', 'CHF ', '瑞士法郎', '瑞士法郎', 'Swiss Franc'],
    ['SE', '瑞典', '瑞典', 'Sweden', 'europe', 0, 'SEK', 'kr ', '瑞典克朗', '瑞典克朗', 'Swedish Krona'],
    ['NO', '挪威', '挪威', 'Norway', 'europe', 0, 'NOK', 'kr ', '挪威克朗', '挪威克朗', 'Norwegian Krone'],
    ['DK', '丹麦', '丹麥', 'Denmark', 'europe', 0, 'DKK', 'kr ', '丹麦克朗', '丹麥克朗', 'Danish Krone'],
    ['PL', '波兰', '波蘭', 'Poland', 'europe', 0, 'PLN', 'zł ', '波兰兹罗提', '波蘭茲羅提', 'Polish Zloty'],
    ['ES', '西班牙', '西班牙', 'Spain', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['IT', '意大利', '義大利', 'Italy', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['UA', '乌克兰', '烏克蘭', 'Ukraine', 'europe', 0, 'UAH', '₴', '乌克兰格里夫纳', '烏克蘭格里夫納', 'Ukrainian Hryvnia'],
    ['CZ', '捷克', '捷克', 'Czechia', 'europe', 0, 'CZK', 'Kč ', '捷克克朗', '捷克克朗', 'Czech Koruna'],
    ['HU', '匈牙利', '匈牙利', 'Hungary', 'europe', 0, 'HUF', 'Ft ', '匈牙利福林', '匈牙利福林', 'Hungarian Forint'],
    ['RO', '罗马尼亚', '羅馬尼亞', 'Romania', 'europe', 0, 'RON', 'lei ', '罗马尼亚列伊', '羅馬尼亞列伊', 'Romanian Leu'],
    ['AT', '奥地利', '奧地利', 'Austria', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['BE', '比利时', '比利時', 'Belgium', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['PT', '葡萄牙', '葡萄牙', 'Portugal', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['IE', '爱尔兰', '愛爾蘭', 'Ireland', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['FI', '芬兰', '芬蘭', 'Finland', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['GR', '希腊', '希臘', 'Greece', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['SK', '斯洛伐克', '斯洛伐克', 'Slovakia', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['SI', '斯洛文尼亚', '斯洛維尼亞', 'Slovenia', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['HR', '克罗地亚', '克羅埃西亞', 'Croatia', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['BG', '保加利亚', '保加利亞', 'Bulgaria', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['RS', '塞尔维亚', '塞爾維亞', 'Serbia', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['LT', '立陶宛', '立陶宛', 'Lithuania', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['LV', '拉脱维亚', '拉脫維亞', 'Latvia', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['EE', '爱沙尼亚', '愛沙尼亞', 'Estonia', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['LU', '卢森堡', '盧森堡', 'Luxembourg', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['IS', '冰岛', '冰島', 'Iceland', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['MT', '马耳他', '馬爾他', 'Malta', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['CY', '塞浦路斯', '賽普勒斯', 'Cyprus', 'europe', 0, 'EUR', '€', '欧元', '歐元', 'Euro'],
    ['MX', '墨西哥', '墨西哥', 'Mexico', 'americas', 0, 'MXN', '$', '墨西哥比索', '墨西哥披索', 'Mexican Peso'],
    ['CL', '智利', '智利', 'Chile', 'americas', 0, 'CLP', '$', '智利比索', '智利披索', 'Chilean Peso'],
    ['CO', '哥伦比亚', '哥倫比亞', 'Colombia', 'americas', 0, 'COP', '$', '哥伦比亚比索', '哥倫比亞披索', 'Colombian Peso'],
    ['PE', '秘鲁', '秘魯', 'Peru', 'americas', 0, 'PEN', 'S/ ', '秘鲁索尔', '秘魯索爾', 'Peruvian Sol'],
    ['UY', '乌拉圭', '烏拉圭', 'Uruguay', 'americas', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['EC', '厄瓜多尔', '厄瓜多', 'Ecuador', 'americas', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['CR', '哥斯达黎加', '哥斯大黎加', 'Costa Rica', 'americas', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['PA', '巴拿马', '巴拿馬', 'Panama', 'americas', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['DO', '多米尼加', '多明尼加', 'Dominican Republic', 'americas', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['GT', '危地马拉', '瓜地馬拉', 'Guatemala', 'americas', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['PY', '巴拉圭', '巴拉圭', 'Paraguay', 'americas', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['BO', '玻利维亚', '玻利維亞', 'Bolivia', 'americas', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['JM', '牙买加', '牙買加', 'Jamaica', 'americas', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['TT', '特立尼达和多巴哥', '千里達及托巴哥', 'Trinidad and Tobago', 'americas', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['SV', '萨尔瓦多', '薩爾瓦多', 'El Salvador', 'americas', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['HN', '洪都拉斯', '宏都拉斯', 'Honduras', 'americas', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['NZ', '新西兰', '紐西蘭', 'New Zealand', 'oceania', 0, 'NZD', 'NZ$', '新西兰元', '紐西蘭元', 'New Zealand Dollar'],
    ['FJ', '斐济', '斐濟', 'Fiji', 'oceania', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['PG', '巴布亚新几内亚', '巴布亞紐幾內亞', 'Papua New Guinea', 'oceania', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['GU', '关岛', '關島', 'Guam', 'oceania', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['WS', '萨摩亚', '薩摩亞', 'Samoa', 'oceania', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['AE', '阿联酋', '阿聯酋', 'United Arab Emirates', 'mea', 0, 'AED', 'AED ', '阿联酋迪拉姆', '阿聯酋迪拉姆', 'UAE Dirham'],
    ['SA', '沙特阿拉伯', '沙烏地阿拉伯', 'Saudi Arabia', 'mea', 0, 'SAR', 'SAR ', '沙特里亚尔', '沙烏地里亞爾', 'Saudi Riyal'],
    ['IL', '以色列', '以色列', 'Israel', 'mea', 0, 'ILS', '₪ ', '以色列新谢克尔', '以色列新謝克爾', 'Israeli Shekel'],
    ['EG', '埃及', '埃及', 'Egypt', 'mea', 0, 'EGP', 'EGP ', '埃及镑', '埃及鎊', 'Egyptian Pound'],
    ['ZA', '南非', '南非', 'South Africa', 'mea', 0, 'ZAR', 'R ', '南非兰特', '南非蘭特', 'South African Rand'],
    ['KE', '肯尼亚', '肯亞', 'Kenya', 'mea', 0, 'KES', 'KSh ', '肯尼亚先令', '肯亞先令', 'Kenyan Shilling'],
    ['QA', '卡塔尔', '卡達', 'Qatar', 'mea', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['KW', '科威特', '科威特', 'Kuwait', 'mea', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['OM', '阿曼', '阿曼', 'Oman', 'mea', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['BH', '巴林', '巴林', 'Bahrain', 'mea', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['JO', '约旦', '約旦', 'Jordan', 'mea', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['MA', '摩洛哥', '摩洛哥', 'Morocco', 'mea', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['TN', '突尼斯', '突尼西亞', 'Tunisia', 'mea', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['GH', '加纳', '迦納', 'Ghana', 'mea', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['TZ', '坦桑尼亚', '坦尚尼亞', 'Tanzania', 'mea', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['UG', '乌干达', '烏干達', 'Uganda', 'mea', 0, 'USD', '$', '美元', '美元', 'US Dollar'],
    ['ET', '埃塞俄比亚', '衣索比亞', 'Ethiopia', 'mea', 0, 'USD', '$', '美元', '美元', 'US Dollar']
  ];

  const PLAN_REGION_CATALOG = RAW_GLOBAL_REGIONS.map((r) => ({
    code: r[0],
    zh: r[1],
    tw: r[2],
    en: r[3],
    group: r[4],
    hot: Boolean(r[5]),
    curCode: r[6],
    curSym: r[7],
    curZh: r[8],
    curTw: r[9],
    curEn: r[10]
  }));

  const GROUP_ORDER = ['all', 'hot', 'asia', 'europe', 'americas', 'oceania', 'mea'];

  function clampNum(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function escapeHtmlText(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function stripEmojiFlags(str) {
    return String(str || '')
      .replace(/[\u{1F1E6}-\u{1F1FF}]{2}\s*/gu, '')
      .replace(/[\u{1F300}-\u{1FAFF}\u2728]\s*/gu, '')
      .trim();
  }

  const REGION_DISPLAY_NAMES_CACHE = new Map();

  function resolveIntlRegionLocale(lang) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.getPanelDateLocale === 'function') {
      try {
        const loc = globalThis.getPanelDateLocale(lang);
        if (loc) return loc;
      } catch { }
    }
    const raw = String(lang || '').trim();
    return raw ? raw.replace(/_/g, '-') : 'en';
  }

  function getIntlLocalizedRegionName(code, lang) {
    try {
      if (typeof Intl === 'undefined' || typeof Intl.DisplayNames !== 'function') return '';
      const rawCode = String(code || '').trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(rawCode)) return '';
      const isoCode = rawCode === 'UK' ? 'GB' : rawCode;
      const loc = resolveIntlRegionLocale(lang);
      let dn = REGION_DISPLAY_NAMES_CACHE.get(loc);
      if (!dn) {
        dn = new Intl.DisplayNames([loc], { type: 'region' });
        REGION_DISPLAY_NAMES_CACHE.set(loc, dn);
      }
      const resolved = dn.of(isoCode);
      return (resolved && resolved !== isoCode && resolved !== rawCode) ? resolved : '';
    } catch {
      return '';
    }
  }

  function getLocalizedRegionName(item, lang) {
    if (!item) return '';
    const norm = String(lang || 'zh-CN');
    if (norm === 'zh-TW') return item.tw || item.zh;
    if (norm === 'zh-CN') return item.zh;
    if (norm === 'en' || /^en[-_]/i.test(norm)) return item.en || item.zh;
    if (item.code && item.code !== 'AUTO') {
      const intlName = getIntlLocalizedRegionName(item.code, norm);
      if (intlName) return intlName;
    }
    return item.en || item.zh;
  }

  function getLocalizedCurrencyName(item, lang) {
    if (!item) return '';
    const norm = String(lang || 'zh-CN');
    if (norm === 'zh-TW') return item.curTw || item.curZh;
    if (norm === 'zh-CN') return item.curZh;
    return item.curEn || item.curCode;
  }

  function findCatalogRegion(query) {
    if (!query || typeof query !== 'string') return null;
    const raw = stripEmojiFlags(query);
    if (!raw || raw === '未知' || raw.toLowerCase() === 'unknown' || raw === 'AUTO' || raw.includes('未设置') || raw.includes('未設定') || /^auto\b/i.test(raw)) {
      return PLAN_REGION_CATALOG[0];
    }
    const q = raw.toLowerCase();
    const codeMatch = raw.match(/(?:^|\b|\()([A-Z]{2})(?:\b|\)|$)/);
    if (codeMatch) {
      let c = codeMatch[1].toUpperCase();
      if (c === 'UK') c = 'GB';
      const byCode = PLAN_REGION_CATALOG.find((x) => x.code === c);
      if (byCode) return byCode;
    }
    const exact = PLAN_REGION_CATALOG.find((x) =>
      x.code.toLowerCase() === q
      || x.zh.toLowerCase() === q
      || x.tw.toLowerCase() === q
      || x.en.toLowerCase() === q
    );
    if (exact) return exact;
    return PLAN_REGION_CATALOG.find((x) =>
      x.code !== 'AUTO' && (
        q.includes(x.zh.toLowerCase())
        || q.includes(x.tw.toLowerCase())
        || q.includes(x.en.toLowerCase())
      )
    ) || null;
  }

  function findCatalogByCurrency(curCode) {
    let c = String(curCode || 'USD').trim().toUpperCase();
    if (c === 'NTD') c = 'TWD';
    return PLAN_REGION_CATALOG.find((x) => x.code !== 'AUTO' && x.curCode === c) || PLAN_REGION_CATALOG[1];
  }

  const FLAG_SVG_CACHE = new Map();
  const LANG_FLAG_SVG_CACHE = new Map();
  const H3_FLAGS = {
    DE: ['#111111', '#dd0000', '#ffce00'],
    RU: ['#ffffff', '#0039a6', '#d52b1e'],
    NL: ['#ae1c28', '#ffffff', '#21468b'],
    CO: ['#fcd116', '#003893', '#ce1126'],
    EG: ['#ce1126', '#ffffff', '#111111'],
    AR: ['#74acdf', '#ffffff', '#74acdf'],
    IN: ['#ff9933', '#ffffff', '#138808'],
    TH: ['#a51931', '#ffffff', '#2d2a4a'],
    ES: ['#aa151b', '#f1bf00', '#aa151b'],
    AT: ['#ed2939', '#ffffff', '#ed2939'],
    HU: ['#cd2a3e', '#ffffff', '#436f4d'],
    BG: ['#ffffff', '#00966e', '#d62612'],
    EE: ['#0072ce', '#111111', '#ffffff'],
    LT: ['#fdb913', '#006a44', '#c1272d'],
    LV: ['#9e3039', '#ffffff', '#9e3039'],
    LU: ['#ed2939', '#ffffff', '#00a1de'],
    HR: ['#ff0000', '#ffffff', '#171796'],
    SI: ['#ffffff', '#005da4', '#ed1c24'],
    SK: ['#ffffff', '#0b4ea2', '#ee1c25'],
    RS: ['#c6363c', '#0c4076', '#ffffff'],
    BO: ['#d52b1e', '#f9e300', '#007934'],
    PY: ['#d52b1e', '#ffffff', '#0038a8'],
    EC: ['#ffdd00', '#034ea2', '#ed1c24'],
    HN: ['#0073cf', '#ffffff', '#0073cf'],
    SV: ['#0f47af', '#ffffff', '#0f47af'],
    GH: ['#ce1126', '#fcd116', '#006b3f'],
    ET: ['#078930', '#fcdd09', '#da121a'],
    AM: ['#d90012', '#0033a0', '#f2a800'],
    AZ: ['#0092bc', '#e4002b', '#00af66']
  };
  const V3_FLAGS = {
    FR: ['#002395', '#ffffff', '#ed2939'],
    IT: ['#009246', '#ffffff', '#ce2b37'],
    NG: ['#008751', '#ffffff', '#008751'],
    MX: ['#006847', '#ffffff', '#ce1126'],
    CA: ['#d80621', '#ffffff', '#d80621'],
    BE: ['#111111', '#fae042', '#ed2939'],
    IE: ['#169b62', '#ffffff', '#ff883e'],
    RO: ['#002b7f', '#fcd116', '#ce1126'],
    PE: ['#d91023', '#ffffff', '#d91023'],
    GT: ['#4997d0', '#ffffff', '#4997d0']
  };
  const H2_FLAGS = {
    UA: ['#0057b7', '#ffd700'],
    PL: ['#ffffff', '#dc143c'],
    ID: ['#ce1126', '#ffffff'],
    SG: ['#ef3340', '#ffffff'],
    CZ: ['#ffffff', '#d7141a'],
    PH: ['#0038a8', '#ce1126']
  };
  const NORDIC_FLAGS = {
    SE: ['#006aa7', '#fecc00'],
    DK: ['#c60c30', '#ffffff'],
    NO: ['#ba0c2f', '#ffffff'],
    FI: ['#ffffff', '#003580'],
    IS: ['#02529c', '#dc1e35']
  };

  function renderRegionFlagSvg(code, size) {
    const norm = String(code || 'AUTO').trim().toUpperCase();
    const resolvedCode = norm === 'UK' ? 'GB' : norm;
    const s = Number(size) || 20;
    const key = `${resolvedCode}_${s}`;
    if (FLAG_SVG_CACHE.has(key)) return FLAG_SVG_CACHE.get(key);

    let body = '';
    if (resolvedCode === 'AUTO') {
      body = '<rect width="24" height="24" fill="#1e293b"/><circle cx="12" cy="12" r="7.5" fill="none" stroke="#60a5fa" stroke-width="1.35"/><ellipse cx="12" cy="12" rx="3.7" ry="7.5" fill="none" stroke="#60a5fa" stroke-width="1.2"/><path d="M4.6 12h14.8M6.1 8.5h11.8M6.1 15.5h11.8" stroke="#60a5fa" stroke-width="1.1"/>';
    } else if (resolvedCode === 'US') {
      body = '<rect width="24" height="24" fill="#b22234"/><path d="M0 4h24M0 8h24M0 12h24M0 16h24M0 20h24" stroke="#ffffff" stroke-width="2"/><rect width="12" height="12" fill="#3c3b6e"/><circle cx="3.5" cy="3.5" r="1" fill="#ffffff"/><circle cx="8.5" cy="3.5" r="1" fill="#ffffff"/><circle cx="6" cy="6.5" r="1" fill="#ffffff"/><circle cx="3.5" cy="9" r="1" fill="#ffffff"/><circle cx="8.5" cy="9" r="1" fill="#ffffff"/>';
    } else if (resolvedCode === 'CN') {
      body = '<rect width="24" height="24" fill="#de2910"/><polygon points="7,4.7 7.75,7 10.1,7 8.2,8.4 8.95,10.7 7,9.3 5.05,10.7 5.8,8.4 3.9,7 6.25,7" fill="#ffde00"/><circle cx="12.4" cy="5.2" r="0.95" fill="#ffde00"/><circle cx="14.1" cy="7.4" r="0.95" fill="#ffde00"/><circle cx="13.8" cy="10.2" r="0.95" fill="#ffde00"/><circle cx="11.9" cy="12.1" r="0.95" fill="#ffde00"/>';
    } else if (resolvedCode === 'JP') {
      body = '<rect width="24" height="24" fill="#ffffff"/><circle cx="12" cy="12" r="5.5" fill="#bc002d"/>';
    } else if (resolvedCode === 'KR') {
      body = '<rect width="24" height="24" fill="#ffffff"/><path d="M12 6.5a5.5 5.5 0 0 1 0 11 2.75 2.75 0 0 1 0-5.5 2.75 2.75 0 0 0 0-5.5z" fill="#cd2e3a"/><path d="M12 17.5a5.5 5.5 0 0 1 0-11 2.75 2.75 0 0 0 0 5.5 2.75 2.75 0 0 1 0 5.5z" fill="#0047a0"/><path d="M4.2 6.4l2.4-2.4M5.3 7.5l2.4-2.4M17.4 4l2.4 2.4M16.3 5.1l2.4 2.4M4.2 17.6l2.4 2.4M5.3 16.5l2.4 2.4M17.4 20l2.4-2.4M16.3 18.9l2.4-2.4" stroke="#111111" stroke-width="1" stroke-linecap="round"/>';
    } else if (resolvedCode === 'HKTWMO') {
      body = '<path d="M12 12 L1.61 18 A12 12 0 0 1 12 0 Z" fill="#de2910"/>'
        + '<g transform="translate(6.7 8.6)" fill="#ffffff">'
        + '<path d="M0 -0.45 C-0.95 -1.15 -1.05 -2.55 0.15 -3.15 C0.85 -2.5 0.95 -1.35 0 -0.45 Z"/>'
        + '<path d="M0 -0.45 C-0.95 -1.15 -1.05 -2.55 0.15 -3.15 C0.85 -2.5 0.95 -1.35 0 -0.45 Z" transform="rotate(72)"/>'
        + '<path d="M0 -0.45 C-0.95 -1.15 -1.05 -2.55 0.15 -3.15 C0.85 -2.5 0.95 -1.35 0 -0.45 Z" transform="rotate(144)"/>'
        + '<path d="M0 -0.45 C-0.95 -1.15 -1.05 -2.55 0.15 -3.15 C0.85 -2.5 0.95 -1.35 0 -0.45 Z" transform="rotate(216)"/>'
        + '<path d="M0 -0.45 C-0.95 -1.15 -1.05 -2.55 0.15 -3.15 C0.85 -2.5 0.95 -1.35 0 -0.45 Z" transform="rotate(288)"/>'
        + '</g>'
        + '<path d="M12 12 L12 0 A12 12 0 0 1 22.39 18 Z" fill="#fe0000"/>'
        + '<path d="M12 12 L12 0 A12 12 0 0 1 23.97 11.2 L12 11.2 Z" fill="#000095"/>'
        + '<polygon points="16.2,3.5 16.73,4.82 17.85,3.94 17.65,5.35 19.06,5.15 18.18,6.27 19.5,6.8 18.18,7.33 19.06,8.45 17.65,8.25 17.85,9.66 16.73,8.78 16.2,10.1 15.67,8.78 14.55,9.66 14.75,8.25 13.34,8.45 14.22,7.33 12.9,6.8 14.22,6.27 13.34,5.15 14.75,5.35 14.55,3.94 15.67,4.82" fill="#ffffff"/>'
        + '<circle cx="16.2" cy="6.8" r="2.08" fill="#000095"/>'
        + '<circle cx="16.2" cy="6.8" r="1.75" fill="#ffffff"/>'
        + '<path d="M12 12 L22.39 18 A12 12 0 0 1 1.61 18 Z" fill="#00785e"/>'
        + '<polygon points="12,13.65 12.24,14.26 12.9,14.3 12.4,14.7 12.56,15.34 12,14.97 11.44,15.34 11.6,14.7 11.1,14.3 11.76,14.26" fill="#ffde00"/>'
        + '<circle cx="10.1" cy="15.05" r="0.52" fill="#ffde00"/>'
        + '<circle cx="13.9" cy="15.05" r="0.52" fill="#ffde00"/>'
        + '<circle cx="8.55" cy="16.0" r="0.48" fill="#ffde00"/>'
        + '<circle cx="15.45" cy="16.0" r="0.48" fill="#ffde00"/>'
        + '<path d="M12 15.85 C13.25 16.8 13.15 18.3 12 18.95 C10.85 18.3 10.75 16.8 12 15.85 Z" fill="#ffffff"/>'
        + '<path d="M11.55 18.9 C9.95 18.8 8.85 17.9 8.65 16.8 C9.85 17 10.95 17.7 11.55 18.9 Z" fill="#ffffff"/>'
        + '<path d="M12.45 18.9 C14.05 18.8 15.15 17.9 15.35 16.8 C14.15 17 13.05 17.7 12.45 18.9 Z" fill="#ffffff"/>'
        + '<path d="M8.4 19.95 Q12 19.25 15.6 19.95" fill="none" stroke="#ffffff" stroke-width="0.72" stroke-linecap="round"/>'
        + '<path d="M9.4 21h5.2M10.4 22h3.2" stroke="#ffffff" stroke-width="0.65" stroke-linecap="round"/>'
        + '<path d="M12 12 L12 0 M12 12 L22.39 18 M12 12 L1.61 18" stroke="rgba(255,255,255,0.78)" stroke-width="0.65" stroke-linecap="round"/>';
    } else if (resolvedCode === 'TW') {
      body = '<rect width="24" height="24" fill="#fe0000"/><rect width="12.5" height="12.5" fill="#000095"/><circle cx="6.4" cy="6.4" r="3" fill="#ffffff"/>';
    } else if (resolvedCode === 'TR') {
      body = '<rect width="24" height="24" fill="#e30a17"/><circle cx="10.4" cy="12" r="5" fill="#ffffff"/><circle cx="12" cy="12" r="4" fill="#e30a17"/><circle cx="15.8" cy="12" r="1.4" fill="#ffffff"/>';
    } else if (resolvedCode === 'GB') {
      body = '<rect width="24" height="24" fill="#012169"/><path d="M0 0l24 24M24 0L0 24" stroke="#ffffff" stroke-width="4"/><path d="M0 0l24 24M24 0L0 24" stroke="#c8102e" stroke-width="2"/><path d="M12 0v24M0 12h24" stroke="#ffffff" stroke-width="5.5"/><path d="M12 0v24M0 12h24" stroke="#c8102e" stroke-width="3.2"/>';
    } else if (resolvedCode === 'EU') {
      body = '<rect width="24" height="24" fill="#003399"/><circle cx="12" cy="12" r="6.2" fill="none" stroke="#ffcc00" stroke-width="1.8" stroke-dasharray="1.4 1.85"/>';
    } else if (resolvedCode === 'BR') {
      body = '<rect width="24" height="24" fill="#009c3b"/><polygon points="12,3.5 21,12 12,20.5 3,12" fill="#ffdf00"/><circle cx="12" cy="12" r="4.3" fill="#002776"/><path d="M8.2 11.1c2.4-0.9 5.3-0.5 7.6 1.1" fill="none" stroke="#ffffff" stroke-width="1.15" stroke-linecap="round"/>';
    } else if (resolvedCode === 'ES') {
      body = '<rect width="24" height="6" fill="#aa151b"/><rect y="6" width="24" height="12" fill="#f1bf00"/><rect y="18" width="24" height="6" fill="#aa151b"/><rect x="5.4" y="9.3" width="3.2" height="5.2" rx="1" fill="#aa151b"/><rect x="6.2" y="10.2" width="1.6" height="3.2" rx="0.4" fill="#f1bf00"/>';
    } else if (resolvedCode === 'IN') {
      body = '<rect width="24" height="8" fill="#ff9933"/><rect y="8" width="24" height="8" fill="#ffffff"/><rect y="16" width="24" height="8" fill="#138808"/><circle cx="12" cy="12" r="2.75" fill="none" stroke="#000080" stroke-width="1.15"/><circle cx="12" cy="12" r="0.7" fill="#000080"/><path d="M12 9.4v5.2M9.4 12h5.2M10.2 10.2l3.6 3.6M13.8 10.2l-3.6 3.6" stroke="#000080" stroke-width="0.55"/>';
    } else if (resolvedCode === 'TH') {
      body = '<rect width="24" height="4" fill="#a51931"/><rect y="4" width="24" height="4" fill="#ffffff"/><rect y="8" width="24" height="8" fill="#2d2a4a"/><rect y="16" width="24" height="4" fill="#ffffff"/><rect y="20" width="24" height="4" fill="#a51931"/>';
    } else if (resolvedCode === 'NO') {
      body = '<rect width="24" height="24" fill="#ba0c2f"/><path d="M8.5 0v24M0 12h24" stroke="#ffffff" stroke-width="5.6"/><path d="M8.5 0v24M0 12h24" stroke="#00205b" stroke-width="2.8"/>';
    } else if (resolvedCode === 'HK') {
      const hkPetal = '<path d="M0 -0.55 C-2.25 -1.95 -2.65 -5.35 0.45 -7.4 C2.3 -5.65 2.05 -2.35 0 -0.55 Z" fill="#ffffff"/>'
        + '<path d="M0 -1.35 Q-0.6 -3.15 -0.12 -4.5" fill="none" stroke="#de2910" stroke-width="0.46" stroke-linecap="round"/>'
        + '<circle cx="-0.06" cy="-4.95" r="0.55" fill="#de2910"/>';
      body = '<rect width="24" height="24" fill="#de2910"/>'
        + '<g transform="translate(12 12)">'
        + `<g>${hkPetal}</g>`
        + `<g transform="rotate(72)">${hkPetal}</g>`
        + `<g transform="rotate(144)">${hkPetal}</g>`
        + `<g transform="rotate(216)">${hkPetal}</g>`
        + `<g transform="rotate(288)">${hkPetal}</g>`
        + '</g>';
    } else if (resolvedCode === 'CH') {
      body = '<rect width="24" height="24" fill="#d52b1e"/><path d="M12 5.5v13M5.5 12h13" stroke="#ffffff" stroke-width="4"/>';
    } else if (resolvedCode === 'VN') {
      body = '<rect width="24" height="24" fill="#da251d"/><polygon points="12,6 13.6,10.6 18.4,10.6 14.5,13.4 16,18 12,15.2 8,18 9.5,13.4 5.6,10.6 10.4,10.6" fill="#ffff00"/>';
    } else if (resolvedCode === 'MY') {
      body = '<rect width="24" height="24" fill="#cc0001"/><path d="M0 2.57h24M0 6h24M0 9.43h24M0 12.86h24M0 16.29h24M0 19.71h24M0 23.14h24" stroke="#ffffff" stroke-width="1.7"/><rect width="12.6" height="12.2" fill="#010066"/><circle cx="5.2" cy="6.1" r="3.1" fill="#ffcc00"/><circle cx="6.3" cy="6.1" r="2.5" fill="#010066"/><polygon points="9.3,3.5 9.85,5.1 11.5,5.1 10.15,6.1 10.65,7.7 9.3,6.7 7.95,7.7 8.45,6.1 7.1,5.1 8.75,5.1" fill="#ffcc00"/>';
    } else if (resolvedCode === 'MX') {
      body = '<rect width="8" height="24" fill="#006847"/><rect x="8" width="8" height="24" fill="#ffffff"/><rect x="16" width="8" height="24" fill="#ce1126"/><path d="M9.7 13.3a2.4 2.4 0 0 0 4.6 0" fill="none" stroke="#006847" stroke-width="0.95" stroke-linecap="round"/><circle cx="12" cy="11.5" r="1.65" fill="#8c5a2b"/><path d="M9.9 10.9l2.1 1.2 2.1-1.2" fill="none" stroke="#d97706" stroke-width="0.95" stroke-linecap="round" stroke-linejoin="round"/>';
    } else if (resolvedCode === 'BD') {
      body = '<rect width="24" height="24" fill="#006a4e"/><circle cx="10.6" cy="12" r="5.4" fill="#f42a41"/>';
    } else if (resolvedCode === 'CZ') {
      body = '<rect width="24" height="12" fill="#ffffff"/><rect y="12" width="24" height="12" fill="#d7141a"/><polygon points="0,0 12.2,12 0,24" fill="#11457e"/>';
    } else if (resolvedCode === 'FI') {
      body = '<rect width="24" height="24" fill="#ffffff"/><path d="M8.5 0v24M0 12h24" stroke="#003580" stroke-width="4.6"/>';
    } else if (resolvedCode === 'PH') {
      body = '<rect width="24" height="12" fill="#0038a8"/><rect y="12" width="24" height="12" fill="#ce1126"/><polygon points="0,0 12.6,12 0,24" fill="#ffffff"/><circle cx="4.6" cy="12" r="2.1" fill="#fcd116"/><path d="M4.6 8.7v6.6M1.3 12h6.6M2.3 9.7l4.6 4.6M6.9 9.7l-4.6 4.6" stroke="#fcd116" stroke-width="0.75" stroke-linecap="round"/><circle cx="1.9" cy="4.2" r="0.82" fill="#fcd116"/><circle cx="1.9" cy="19.8" r="0.82" fill="#fcd116"/><circle cx="9.8" cy="12" r="0.82" fill="#fcd116"/>';
    } else if (resolvedCode === 'KZ') {
      body = '<rect width="24" height="24" fill="#00afca"/><rect x="2.5" y="3" width="1.4" height="18" rx="0.6" fill="#fec50c"/><circle cx="13" cy="10.4" r="3.2" fill="#fec50c"/><path d="M8.3 13.8c1.5 2.1 3.1 2.7 4.7 2.7s3.2-0.6 4.7-2.7c-1.6 0.9-3.1 1.3-4.7 1.3s-3.1-0.4-4.7-1.3z" fill="#fec50c"/>';
    } else if (resolvedCode === 'RO') {
      body = '<rect width="8" height="24" fill="#002b7f"/><rect x="8" width="8" height="24" fill="#fcd116"/><rect x="16" width="8" height="24" fill="#ce1126"/>';
    } else if (resolvedCode === 'LK') {
      body = '<rect width="24" height="24" fill="#ffbe29"/><rect x="2.2" y="3.2" width="3.1" height="17.6" fill="#00534e"/><rect x="5.3" y="3.2" width="3.1" height="17.6" fill="#eb7400"/><rect x="9.8" y="3.2" width="12" height="17.6" fill="#8d153a"/><circle cx="11.2" cy="4.8" r="0.65" fill="#ffbe29"/><circle cx="20.4" cy="4.8" r="0.65" fill="#ffbe29"/><circle cx="11.2" cy="19.2" r="0.65" fill="#ffbe29"/><circle cx="20.4" cy="19.2" r="0.65" fill="#ffbe29"/><path d="M13.2 14.8h5.2l-0.6-3.4-1.8 0.6-1.1-2.1-1.7 1.3 0.7 2.1z" fill="#ffbe29"/><path d="M12.6 8.8v5.2" stroke="#ffbe29" stroke-width="0.95" stroke-linecap="round"/>';
    } else if (resolvedCode === 'SE') {
      body = '<rect width="24" height="24" fill="#006aa7"/><path d="M8.5 0v24M0 12h24" stroke="#fecc00" stroke-width="4.4"/>';
    } else if (resolvedCode === 'UZ') {
      body = '<rect width="24" height="7.5" fill="#0099b5"/><rect y="7.5" width="24" height="1" fill="#ce1126"/><rect y="8.5" width="24" height="7" fill="#ffffff"/><rect y="15.5" width="24" height="1" fill="#ce1126"/><rect y="16.5" width="24" height="7.5" fill="#1eb53a"/><circle cx="5.6" cy="4.1" r="2.1" fill="#ffffff"/><circle cx="6.4" cy="4.1" r="1.75" fill="#0099b5"/><circle cx="9.2" cy="2.9" r="0.55" fill="#ffffff"/><circle cx="11.1" cy="2.9" r="0.55" fill="#ffffff"/><circle cx="9.2" cy="5.1" r="0.55" fill="#ffffff"/><circle cx="11.1" cy="5.1" r="0.55" fill="#ffffff"/><circle cx="13" cy="4" r="0.55" fill="#ffffff"/>';
    } else if (resolvedCode === 'PK') {
      body = '<rect width="24" height="24" fill="#01411c"/><rect width="6.5" height="24" fill="#ffffff"/><circle cx="15" cy="12" r="4.6" fill="#ffffff"/><circle cx="16.4" cy="11.2" r="3.8" fill="#01411c"/>';
    } else if (resolvedCode === 'SA') {
      body = '<rect width="24" height="24" fill="#006c35"/><path d="M6 10.5h12M7 14.5h10" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>';
    } else if (resolvedCode === 'AE') {
      body = '<rect width="24" height="8" fill="#00732f"/><rect y="8" width="24" height="8" fill="#ffffff"/><rect y="16" width="24" height="8" fill="#111111"/><rect width="7" height="24" fill="#ff0000"/>';
    } else if (resolvedCode === 'IL') {
      body = '<rect width="24" height="24" fill="#ffffff"/><rect y="3" width="24" height="2.8" fill="#0038b8"/><rect y="18.2" width="24" height="2.8" fill="#0038b8"/><polygon points="12,8 15.2,13.5 8.8,13.5" fill="none" stroke="#0038b8" stroke-width="1.3"/><polygon points="12,16 15.2,10.5 8.8,10.5" fill="none" stroke="#0038b8" stroke-width="1.3"/>';
    } else if (resolvedCode === 'ZA') {
      body = '<rect width="24" height="12" fill="#e03c31"/><rect y="12" width="24" height="12" fill="#001489"/><path d="M0 4l9 8-9 8" fill="#111111"/><path d="M0 2l10 10L0 22M10 12h14" fill="none" stroke="#007749" stroke-width="3.2"/>';
    } else if (resolvedCode === 'AU' || resolvedCode === 'NZ') {
      body = '<rect width="24" height="24" fill="#00247d"/><rect width="12" height="12" fill="#012169"/><path d="M6 0v12M0 6h12" stroke="#ffffff" stroke-width="2.4"/><path d="M6 0v12M0 6h12" stroke="#c8102e" stroke-width="1.2"/><circle cx="17.8" cy="8.5" r="1.3" fill="#ffffff"/><circle cx="18.2" cy="15.5" r="1.5" fill="#ffffff"/>';
    } else if (NORDIC_FLAGS[resolvedCode]) {
      const [bg, fg] = NORDIC_FLAGS[resolvedCode];
      body = `<rect width="24" height="24" fill="${bg}"/><path d="M8.5 0v24M0 12h24" stroke="${fg}" stroke-width="4.4"/>`;
    } else if (H3_FLAGS[resolvedCode]) {
      const [a, b, c] = H3_FLAGS[resolvedCode];
      body = `<rect width="24" height="8" fill="${a}"/><rect y="8" width="24" height="8" fill="${b}"/><rect y="16" width="24" height="8" fill="${c}"/>`;
    } else if (V3_FLAGS[resolvedCode]) {
      const [a, b, c] = V3_FLAGS[resolvedCode];
      body = `<rect width="8" height="24" fill="${a}"/><rect x="8" width="8" height="24" fill="${b}"/><rect x="16" width="8" height="24" fill="${c}"/>`;
    } else if (H2_FLAGS[resolvedCode]) {
      const [a, b] = H2_FLAGS[resolvedCode];
      body = `<rect width="24" height="12" fill="${a}"/><rect y="12" width="24" height="12" fill="${b}"/>`;
    } else {
      const h1 = ((resolvedCode.charCodeAt(0) || 65) * 37 + (resolvedCode.charCodeAt(1) || 66) * 19) % 360;
      const h2 = (h1 + 145) % 360;
      body = `<rect width="24" height="8" fill="hsl(${h1},56%,44%)"/><rect y="8" width="24" height="8" fill="#f8fafc"/><rect y="16" width="24" height="8" fill="hsl(${h2},52%,38%)"/><circle cx="12" cy="12" r="3.2" fill="hsl(${h1},60%,42%)"/>`;
    }

    const rim = '<circle class="ag-flag-rim" cx="12" cy="12" r="11.4" fill="none" stroke="var(--ag-flag-rim, rgba(15, 23, 42, 0.22))" stroke-width="1.2"/>';
    const svg = `<svg class="ag-plan-flag-svg" data-flag-code="${resolvedCode}" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true" style="display:block;flex-shrink:0;border-radius:50%;overflow:hidden">${body}${rim}</svg>`;
    FLAG_SVG_CACHE.set(key, svg);
    return svg;
  }

  const LANGUAGE_FLAG_CODE_MAP = Object.freeze({
    'zh-CN': 'CN',
    'zh-TW': 'HK',
    en: 'US',
    ja: 'JP',
    ko: 'KR',
    es: 'ES',
    fr: 'FR',
    de: 'DE',
    'pt-BR': 'BR',
    it: 'IT',
    ru: 'RU',
    uk: 'UA',
    ar: 'SA',
    hi: 'IN',
    id: 'ID',
    vi: 'VN',
    th: 'TH',
    tr: 'TR',
    nl: 'NL',
    pl: 'PL',
    'nb-NO': 'NO',
    'es-419': 'MX',
    bn: 'BD',
    cs: 'CZ',
    fi: 'FI',
    fil: 'PH',
    kk: 'KZ',
    ms: 'MY',
    ro: 'RO',
    si: 'LK',
    sv: 'SE',
    uz: 'UZ'
  });

  const LANGUAGE_WHEEL_META = Object.freeze([
    Object.freeze({ code: 'zh-CN', flag: 'CN', nativeLabel: '\u7b80\u4f53\u4e2d\u6587', enLabel: 'Chinese (Simplified)', group: 'asia', hot: true }),
    Object.freeze({ code: 'zh-TW', flag: 'HK', nativeLabel: '\u7e41\u9ad4\u4e2d\u6587', enLabel: 'Chinese (Traditional)', group: 'asia', hot: true }),
    Object.freeze({ code: 'en', flag: 'US', nativeLabel: 'English', enLabel: 'United States · en-US', group: 'americas_mea', hot: true }),
    Object.freeze({ code: 'ja', flag: 'JP', nativeLabel: '\u65e5\u672c\u8a9e', enLabel: 'Japanese', group: 'asia', hot: true }),
    Object.freeze({ code: 'ko', flag: 'KR', nativeLabel: '\ud55c\uad6d\uc5b4', enLabel: 'Korean', group: 'asia', hot: true }),
    Object.freeze({ code: 'es', flag: 'ES', nativeLabel: 'Espa\u00f1ol', enLabel: 'Spanish', group: 'europe', hot: true }),
    Object.freeze({ code: 'fr', flag: 'FR', nativeLabel: 'Fran\u00e7ais', enLabel: 'French', group: 'europe', hot: true }),
    Object.freeze({ code: 'de', flag: 'DE', nativeLabel: 'Deutsch', enLabel: 'German', group: 'europe', hot: true }),
    Object.freeze({ code: 'pt-BR', flag: 'BR', nativeLabel: 'Portugu\u00eas (Brasil)', enLabel: 'Portuguese (Brazil)', group: 'americas_mea', hot: true }),
    Object.freeze({ code: 'it', flag: 'IT', nativeLabel: 'Italiano', enLabel: 'Italian', group: 'europe', hot: false }),
    Object.freeze({ code: 'ru', flag: 'RU', nativeLabel: '\u0420\u0443\u0441\u0441\u043a\u0438\u0439', enLabel: 'Russian', group: 'europe', hot: true }),
    Object.freeze({ code: 'uk', flag: 'UA', nativeLabel: '\u0423\u043a\u0440\u0430\u0457\u043d\u0441\u044c\u043a\u0430', enLabel: 'Ukrainian', group: 'europe', hot: false }),
    Object.freeze({ code: 'ar', flag: 'SA', nativeLabel: '\u0627\u0644\u0639\u0631\u0628\u064a\u0629', enLabel: 'Arabic', group: 'americas_mea', hot: true }),
    Object.freeze({ code: 'hi', flag: 'IN', nativeLabel: '\u0939\u093f\u0928\u094d\u0926\u0940', enLabel: 'Hindi', group: 'asia', hot: false }),
    Object.freeze({ code: 'id', flag: 'ID', nativeLabel: 'Bahasa Indonesia', enLabel: 'Indonesian', group: 'asia', hot: false }),
    Object.freeze({ code: 'vi', flag: 'VN', nativeLabel: 'Ti\u1ebfng Vi\u1ec7t', enLabel: 'Vietnamese', group: 'asia', hot: false }),
    Object.freeze({ code: 'th', flag: 'TH', nativeLabel: '\u0e44\u0e17\u0e22', enLabel: 'Thai', group: 'asia', hot: false }),
    Object.freeze({ code: 'tr', flag: 'TR', nativeLabel: 'T\u00fcrk\u00e7e', enLabel: 'Turkish', group: 'europe', hot: false }),
    Object.freeze({ code: 'nl', flag: 'NL', nativeLabel: 'Nederlands', enLabel: 'Dutch', group: 'europe', hot: false }),
    Object.freeze({ code: 'pl', flag: 'PL', nativeLabel: 'Polski', enLabel: 'Polish', group: 'europe', hot: false }),
    Object.freeze({ code: 'nb-NO', flag: 'NO', nativeLabel: 'Norsk bokm\u00e5l', enLabel: 'Norwegian Bokm\u00e5l', group: 'europe', hot: false }),
    Object.freeze({ code: 'es-419', flag: 'MX', nativeLabel: 'Espa\u00f1ol latinoamericano', enLabel: 'Spanish (Latin America)', group: 'americas_mea', hot: false }),
    Object.freeze({ code: 'bn', flag: 'BD', nativeLabel: '\u09ac\u09be\u0982\u09b2\u09be', enLabel: 'Bengali', group: 'asia', hot: false }),
    Object.freeze({ code: 'cs', flag: 'CZ', nativeLabel: '\u010ce\u0161tina', enLabel: 'Czech', group: 'europe', hot: false }),
    Object.freeze({ code: 'fi', flag: 'FI', nativeLabel: 'Suomi', enLabel: 'Finnish', group: 'europe', hot: false }),
    Object.freeze({ code: 'fil', flag: 'PH', nativeLabel: 'Filipino', enLabel: 'Filipino', group: 'asia', hot: false }),
    Object.freeze({ code: 'kk', flag: 'KZ', nativeLabel: '\u049a\u0430\u0437\u0430\u049b \u0442\u0456\u043b\u0456', enLabel: 'Kazakh', group: 'asia', hot: false }),
    Object.freeze({ code: 'ms', flag: 'MY', nativeLabel: 'Melayu', enLabel: 'Malay', group: 'asia', hot: false }),
    Object.freeze({ code: 'ro', flag: 'RO', nativeLabel: 'Rom\u00e2n\u0103', enLabel: 'Romanian', group: 'europe', hot: false }),
    Object.freeze({ code: 'si', flag: 'LK', nativeLabel: '\u0dc3\u0dd2\u0d82\u0dc4\u0dbd', enLabel: 'Sinhala', group: 'asia', hot: false }),
    Object.freeze({ code: 'sv', flag: 'SE', nativeLabel: 'Svenska', enLabel: 'Swedish', group: 'europe', hot: false }),
    Object.freeze({ code: 'uz', flag: 'UZ', nativeLabel: 'O\u2018zbek', enLabel: 'Uzbek', group: 'asia', hot: false })
  ]);

  const LANGUAGE_WHEEL_GROUP_ORDER = Object.freeze(['all', 'hot', 'asia', 'europe', 'americas_mea']);

  function normalizeLanguageCodeForFlag(langCode) {
    const raw = String(langCode || '').trim();
    if (!raw) return 'zh-CN';
    if (Object.prototype.hasOwnProperty.call(LANGUAGE_FLAG_CODE_MAP, raw)) return raw;
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG_EXACT__ === 'function') {
      const exact = globalThis.__AG_NORMALIZE_PANEL_LANG_EXACT__(raw);
      if (exact && Object.prototype.hasOwnProperty.call(LANGUAGE_FLAG_CODE_MAP, exact)) {
        return exact;
      }
    }
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      const normalized = globalThis.__AG_NORMALIZE_PANEL_LANG__(raw);
      if (normalized && Object.prototype.hasOwnProperty.call(LANGUAGE_FLAG_CODE_MAP, normalized)) {
        return normalized;
      }
    }
    const low = raw.toLowerCase().replace(/_/g, '-');
    if (low === 'zh-tw' || low === 'zh-hk' || low === 'zh-mo' || low.startsWith('zh-hant') || low === 'tw') return 'zh-TW';
    if (low === 'zh' || low.startsWith('zh-')) return 'zh-CN';
    if (low === 'en' || low.startsWith('en-')) return 'en';
    if (low === 'ja' || low.startsWith('ja-')) return 'ja';
    if (low === 'ko' || low.startsWith('ko-')) return 'ko';
    if (low === 'es-419' || /^es-(?:419|ar|bo|br|bz|cl|co|cr|cu|do|ec|gt|hn|jp|mx|ni|pa|pe|pr|py|sv|us|uy|ve)(?:-|$)/.test(low)) return 'es-419';
    if (low === 'es' || low.startsWith('es-')) return 'es';
    if (low === 'fr' || low.startsWith('fr-')) return 'fr';
    if (low === 'de' || low.startsWith('de-')) return 'de';
    if (low === 'pt' || low.startsWith('pt-')) return 'pt-BR';
    if (low === 'it' || low.startsWith('it-')) return 'it';
    if (low === 'ru' || low.startsWith('ru-')) return 'ru';
    if (low === 'uk' || low.startsWith('uk-')) return 'uk';
    if (low === 'ar' || low.startsWith('ar-')) return 'ar';
    if (low === 'hi' || low.startsWith('hi-')) return 'hi';
    if (low === 'id' || low === 'in' || low.startsWith('id-') || low.startsWith('in-')) return 'id';
    if (low === 'vi' || low.startsWith('vi-')) return 'vi';
    if (low === 'th' || low.startsWith('th-')) return 'th';
    if (low === 'tr' || low.startsWith('tr-')) return 'tr';
    if (low === 'nl' || low.startsWith('nl-')) return 'nl';
    if (low === 'pl' || low.startsWith('pl-')) return 'pl';
    if (low === 'nb' || low.startsWith('nb-') || low === 'no' || low.startsWith('no-')) return 'nb-NO';
    if (low === 'bn' || low.startsWith('bn-')) return 'bn';
    if (low === 'cs' || low.startsWith('cs-') || low === 'cz' || low.startsWith('cz-')) return 'cs';
    if (low === 'fi' || low.startsWith('fi-')) return 'fi';
    if (low === 'fil' || low.startsWith('fil-') || low === 'tl' || low.startsWith('tl-')) return 'fil';
    if (low === 'kk' || low.startsWith('kk-')) return 'kk';
    if (low === 'ms' || low.startsWith('ms-')) return 'ms';
    if (low === 'ro' || low.startsWith('ro-')) return 'ro';
    if (low === 'si' || low.startsWith('si-')) return 'si';
    if (low === 'sv' || low.startsWith('sv-')) return 'sv';
    if (low === 'uz' || low.startsWith('uz-')) return 'uz';
    return 'zh-CN';
  }

  function resolveLanguageFlagCode(langCode) {
    const norm = normalizeLanguageCodeForFlag(langCode);
    return LANGUAGE_FLAG_CODE_MAP[norm] || 'AUTO';
  }

  function renderLanguageFlagSvg(langCode, size) {
    const norm = normalizeLanguageCodeForFlag(langCode);
    const flagCode = resolveLanguageFlagCode(norm);
    const s = Number(size) || 20;
    const key = `${norm}_${flagCode}_${s}`;
    if (LANG_FLAG_SVG_CACHE.has(key)) return LANG_FLAG_SVG_CACHE.get(key);
    const baseSvg = renderRegionFlagSvg(flagCode, s);
    const tagged = baseSvg.replace('<svg ', `<svg data-lang-code="${escapeHtmlText(norm)}" `);
    LANG_FLAG_SVG_CACHE.set(key, tagged);
    return tagged;
  }

  function getLanguageWheelCatalog(panelLanguages, uiLang) {
    const sourceList = (Array.isArray(panelLanguages) && panelLanguages.length)
      ? panelLanguages
      : ((typeof globalThis !== 'undefined' && Array.isArray(globalThis.__AG_PANEL_LANGUAGES__) && globalThis.__AG_PANEL_LANGUAGES__.length)
        ? globalThis.__AG_PANEL_LANGUAGES__
        : LANGUAGE_WHEEL_META.map((m) => ({ code: m.code, label: m.nativeLabel })));
    const metaByCode = new Map(LANGUAGE_WHEEL_META.map((m) => [m.code, m]));
    let englishDn = null;
    let localDn = null;
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      try { englishDn = new Intl.DisplayNames(['en'], { type: 'language' }); } catch { englishDn = null; }
      try { localDn = new Intl.DisplayNames([uiLang || 'en'], { type: 'language' }); } catch { localDn = null; }
    }
    const normSearch = (val) => String(val || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
    return sourceList.map((entry) => {
      const code = String(entry?.code || '').trim();
      const meta = metaByCode.get(code) || { flag: resolveLanguageFlagCode(code), nativeLabel: entry?.label || code, enLabel: entry?.label || code, group: 'europe', hot: false };
      const nativeLabel = String(entry?.label || meta.nativeLabel || code);
      const displayCode = code === 'zh-CN' ? 'zh-Hans' : (code === 'zh-TW' ? 'zh-Hant' : code);
      let englishName = meta.enLabel || nativeLabel;
      if (englishDn) {
        try {
          const dnVal = englishDn.of(displayCode);
          if (dnVal) englishName = dnVal;
        } catch { }
      }
      if (code === 'en') englishName = 'United States · en-US';
      let localName = '';
      if (localDn) {
        try { localName = localDn.of(displayCode) || ''; } catch { localName = ''; }
      }
      return {
        code,
        flagCode: meta.flag || resolveLanguageFlagCode(code),
        nativeLabel,
        enLabel: englishName,
        localName,
        group: meta.group || 'europe',
        hot: Boolean(meta.hot),
        searchIndex: normSearch([code, displayCode, nativeLabel, englishName, meta.enLabel, code === 'en' ? 'English (US) en-US United States' : '', localName].filter(Boolean).join(' '))
      };
    });
  }

  const VALID_PRICE_ANIMS = ['slot', 'focus', 'count'];
  const VALID_PLATINUM_PRESETS = ['warm18k', 'pt950', 'champagnePt'];
  const VALID_GOLD_PRESETS = ['rose', 'champagne', 'neon'];

  function normalizePlanUiPrefs(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      priceAnim: VALID_PRICE_ANIMS.includes(src.priceAnim) ? src.priceAnim : 'slot',
      priceMs: Number.isFinite(Number(src.priceMs)) ? clampNum(Math.round(Number(src.priceMs)), 180, 900) : 460,
      showDelta: src.showDelta !== false,
      platinumPreset: VALID_PLATINUM_PRESETS.includes(src.platinumPreset) ? src.platinumPreset : 'warm18k',
      goldPreset: VALID_GOLD_PRESETS.includes(src.goldPreset) ? src.goldPreset : 'rose',
      blur: Number.isFinite(Number(src.blur)) ? clampNum(Number(src.blur), 0.5, 5) : 2.4,
      rowH: Number.isFinite(Number(src.rowH)) ? clampNum(Math.round(Number(src.rowH)), 40, 66) : 52,
      damp: Number.isFinite(Number(src.damp)) ? clampNum(Number(src.damp), 0.82, 0.97) : 0.92,
      tilt: Number.isFinite(Number(src.tilt)) ? clampNum(Number(src.tilt), 0, 2.2) : 1.0
    };
  }

  function resolveVisualTierMeta(planStatusOrKey, core) {
    let specKey = '';
    if (typeof planStatusOrKey === 'string') {
      specKey = planStatusOrKey.trim().toLowerCase();
    } else if (planStatusOrKey && typeof planStatusOrKey === 'object') {
      const ps = planStatusOrKey;
      const ovRaw = (ps.planTierOverride && ps.planTierOverride !== 'auto') ? String(ps.planTierOverride).trim().toLowerCase() : '';
      const isOfficialLocked = Boolean(ps.tierLockedByOfficial);
      let officialSpec = '';
      if (core && typeof core.resolvePlanSpecKey === 'function') {
        officialSpec = String(core.resolvePlanSpecKey(ps.tierKey, ps.multiplier, ps.tierName) || '').trim().toLowerCase();
      } else {
        officialSpec = String(ps.tierSpecKey || ps.tierKey || '').trim().toLowerCase();
      }
      if (officialSpec === 'ultra' && Number(ps.multiplier) === 5) officialSpec = 'ultra_5x';
      if (officialSpec === 'ultra' && Number(ps.multiplier) === 20) officialSpec = 'ultra_20x';
      if (isOfficialLocked && officialSpec && officialSpec !== 'unknown') {
        if (officialSpec === 'ultra' && (ovRaw === 'ultra_5x' || ovRaw === 'ultra5' || ovRaw === 'ultra_20x' || ovRaw === 'ultra20')) {
          specKey = ovRaw;
        } else {
          specKey = officialSpec;
        }
      } else {
        const ov = ovRaw;
        if (core && typeof core.resolvePlanSpecKey === 'function') {
          specKey = core.resolvePlanSpecKey(ov || ps.tierKey, ps.multiplier, ov || ps.tierName);
        } else {
          specKey = String(ov || ps.tierSpecKey || ps.tierKey || '').trim().toLowerCase();
        }
        if (specKey === 'ultra' && Number(ps.multiplier) === 5) specKey = 'ultra_5x';
        if (specKey === 'ultra' && Number(ps.multiplier) === 20) specKey = 'ultra_20x';
      }
    }

    if (specKey === 'free') {
      return {
        specKey: 'free',
        visualTier: 'free',
        badgeLabel: 'FREE',
        badgeCls: 'ag-pt-badge-free',
        multLabel: '0.2x',
        materialKey: 'free',
        isUnsplitUltra: false
      };
    }
    if (specKey === 'plus') {
      return {
        specKey: 'plus',
        visualTier: 'pro',
        badgeLabel: 'PLUS',
        badgeCls: 'ag-pt-badge-pro',
        multLabel: '0.5x',
        materialKey: 'plus',
        isUnsplitUltra: false
      };
    }
    if (specKey === 'team_standard') {
      return {
        specKey: 'team_standard',
        visualTier: 'pro',
        badgeLabel: 'TEAM',
        badgeCls: 'ag-pt-badge-pro',
        multLabel: '1x',
        materialKey: 'pro',
        isUnsplitUltra: false
      };
    }
    if (specKey === 'team_premium') {
      return {
        specKey: 'team_premium',
        visualTier: 'ultra5',
        badgeLabel: '5x TEAM',
        badgeCls: 'ag-pt-badge-ultra5',
        multLabel: '5x',
        materialKey: 'ultra5',
        isUnsplitUltra: false
      };
    }
    if (specKey === 'enterprise') {
      return {
        specKey: 'enterprise',
        visualTier: 'ultra5',
        badgeLabel: 'ENTERPRISE',
        badgeCls: 'ag-pt-badge-ultra5',
        multLabel: '5x',
        materialKey: 'ultra5',
        isUnsplitUltra: false
      };
    }
    if (specKey === 'payg') {
      return {
        specKey: 'payg',
        visualTier: 'pro',
        badgeLabel: 'PAYG',
        badgeCls: 'ag-pt-badge-pro',
        multLabel: 'API',
        materialKey: 'plus',
        isUnsplitUltra: false
      };
    }
    if (specKey === 'ultra_5x' || specKey === 'ultra5') {
      return {
        specKey: 'ultra_5x',
        visualTier: 'ultra5',
        badgeLabel: '5x ULTRA',
        badgeCls: 'ag-pt-badge-ultra5',
        multLabel: '5x',
        materialKey: 'ultra5',
        isUnsplitUltra: false
      };
    }
    if (specKey === 'ultra_20x' || specKey === 'ultra20') {
      return {
        specKey: 'ultra_20x',
        visualTier: 'ultra20',
        badgeLabel: '20x ULTRA',
        badgeCls: 'ag-pt-badge-ultra20',
        multLabel: '20x',
        materialKey: 'ultra20',
        isUnsplitUltra: false
      };
    }
    if (specKey === 'ultra') {
      return {
        specKey: 'ultra',
        visualTier: 'ultra5',
        badgeLabel: 'ULTRA',
        badgeCls: 'ag-pt-badge-ultra5',
        multLabel: '5x–20x',
        materialKey: 'ultra',
        isUnsplitUltra: true
      };
    }
    return {
      specKey: 'pro',
      visualTier: 'pro',
      badgeLabel: 'PRO',
      badgeCls: 'ag-pt-badge-pro',
      multLabel: '1x',
      materialKey: 'pro',
      isUnsplitUltra: false
    };
  }

  let latestPlanUiPrefs = normalizePlanUiPrefs();

  function getLatestPlanUiPrefs() {
    return { ...latestPlanUiPrefs };
  }

  function resolveAccountVisualTierMeta(account, planStatus, core) {
    const acc = account && typeof account === 'object' ? account : null;
    const ps = planStatus && typeof planStatus === 'object' ? planStatus : null;
    const accEmail = String(acc?.email || '').trim().toLowerCase();
    const psEmail = String(ps?.email || '').trim().toLowerCase();
    const emailConflict = Boolean(accEmail && psEmail && accEmail !== psEmail);
    const sameAccountAsPlan = Boolean(
      ps && !emailConflict && (
        !acc
        || acc.isActive
        || (accEmail && psEmail && accEmail === psEmail)
      )
    );

    const parseSpecFromText = (rawStr, multHint) => {
      const s = String(rawStr || '').trim().toLowerCase();
      const mult = Number(multHint);
      if (!s && !Number.isFinite(mult)) return '';
      if (s === 'payg' || /pay[\s_-]*as[\s_-]*you[\s_-]*go|\bpayg\b|workspace\s+ai\s+credits|gemini\s+platform\s+api/.test(s)) return 'payg';
      if (s === 'team_premium' || /team[\s_-]*premium|teams_tier_premium|gemini\s+for\s+business\s+premium/.test(s)) return 'team_premium';
      if (s === 'team_standard' || /team[\s_-]*standard|teams_tier_standard|gemini\s+teams\b|gemini\s+for\s+business\b|code[\s_-]*assist[\s_-]*standard|cloudaicompanion[\s_-]*standard|^(?:g1[\s_-]*)?standard[\s_-]*tier$/.test(s)) return 'team_standard';
      if (s === 'enterprise' || /\benterprise\b|teams_tier_enterprise|cloudaicompanion[\s_-]*enterprise|code[\s_-]*assist[\s_-]*enterprise/.test(s)) return 'enterprise';
      if (s === 'ultra_20x' || s === 'ultra20' || (s.includes('ultra') && (/\b20x\b|20\s*倍/.test(s) || mult === 20))) return 'ultra_20x';
      if (s === 'ultra_5x' || s === 'ultra5' || (s.includes('ultra') && (/\b5x\b|5\s*倍/.test(s) || mult === 5))) return 'ultra_5x';
      if (s === 'ultra' || s.includes('ultra')) return 'ultra';
      if (s === 'plus' || /\bplus\b/.test(s)) return 'plus';
      if (s === 'pro' || /\bpro\b/.test(s)) return 'pro';
      if (s === 'free' || s.includes('free') || /\bstarter[\s_-]*quota\b/.test(s)) return 'free';
      return '';
    };

    const parseAccountOfficialSpec = (accountObj) => {
      if (!accountObj || typeof accountObj !== 'object') return '';
      const accMult = accountObj.multiplier ?? accountObj.planMultiplier ?? accountObj.quotaMultiplier ?? accountObj.quota_multiplier ?? accountObj.tier_multiplier;
      const snapTier = accountObj.quotaSnapshot && typeof accountObj.quotaSnapshot === 'object'
        ? (accountObj.quotaSnapshot.tierCode || accountObj.quotaSnapshot.tierName || accountObj.quotaSnapshot.userTier?.name || accountObj.quotaSnapshot.user_tier?.name || accountObj.quotaSnapshot.paid_tier?.name || '')
        : '';
      const orderedCandidates = [
        accountObj.tierSpecKey,
        accountObj.tierCode,
        snapTier,
        accountObj.tierName,
        accountObj.planLabel,
        accountObj.tierId,
        typeof accountObj.userTier === 'string' ? accountObj.userTier : (accountObj.userTier?.name || accountObj.userTier?.id || ''),
        typeof accountObj.user_tier === 'string' ? accountObj.user_tier : (accountObj.user_tier?.name || accountObj.user_tier?.id || ''),
        typeof accountObj.paid_tier === 'string' ? accountObj.paid_tier : (accountObj.paid_tier?.name || accountObj.paid_tier?.id || '')
      ];
      for (const cand of orderedCandidates) {
        const hit = parseSpecFromText(cand, accMult);
        if (hit) return hit;
      }
      return '';
    };

    const allowUltraMultiplierRefine = (officialSpec, overrideRaw) => {
      if (officialSpec !== 'ultra') return officialSpec;
      const ovSpec = parseSpecFromText(overrideRaw, null);
      if (ovSpec === 'ultra_5x' || ovSpec === 'ultra_20x') return ovSpec;
      return officialSpec;
    };

    let specKey = '';
    const accLockedOfficial = Boolean(acc && acc.tierLockedByOfficial);
    if (accLockedOfficial) {
      const accOfficialSpec = parseAccountOfficialSpec(acc);
      if (accOfficialSpec) {
        const refOv = (acc.planTierOverride && acc.planTierOverride !== 'auto')
          ? acc.planTierOverride
          : (sameAccountAsPlan && ps.planTierOverride && ps.planTierOverride !== 'auto' ? ps.planTierOverride : '');
        specKey = allowUltraMultiplierRefine(accOfficialSpec, refOv);
      }
    }

    if (!specKey && sameAccountAsPlan) {
      const ov = (ps.planTierOverride && ps.planTierOverride !== 'auto') ? ps.planTierOverride : '';
      const psOfficialSpec = parseSpecFromText(ps.tierSpecKey, ps.multiplier)
        || parseSpecFromText(ps.tierKey, ps.multiplier)
        || parseSpecFromText(ps.tierName, ps.multiplier)
        || ((core && typeof core.resolvePlanSpecKey === 'function')
          ? (() => {
              const cs = String(core.resolvePlanSpecKey(ps.tierKey, ps.multiplier, ps.tierName) || '').trim().toLowerCase();
              return (cs && cs !== 'unknown') ? cs : '';
            })()
          : '');
      if (ps.tierLockedByOfficial && psOfficialSpec) {
        specKey = allowUltraMultiplierRefine(psOfficialSpec, ov);
      } else {
        specKey = parseSpecFromText(ov, ps.multiplier) || psOfficialSpec;
        if (!specKey && core && typeof core.resolvePlanSpecKey === 'function') {
          const coreSpec = String(core.resolvePlanSpecKey(ov || ps.tierKey, ps.multiplier, ov || ps.tierName) || '').trim().toLowerCase();
          if (coreSpec && coreSpec !== 'unknown') specKey = coreSpec;
        }
      }
      if (specKey === 'ultra' && Number(ps.multiplier) === 5) specKey = 'ultra_5x';
      if (specKey === 'ultra' && Number(ps.multiplier) === 20) specKey = 'ultra_20x';
    }

    if (!specKey && acc) {
      const accOv = (acc.planTierOverride && acc.planTierOverride !== 'auto') ? acc.planTierOverride : '';
      const accMult = acc.multiplier ?? acc.planMultiplier;
      specKey = parseSpecFromText(accOv, accMult) || parseAccountOfficialSpec(acc);
    }

    if (!specKey) {
      return {
        specKey: 'unknown',
        visualTier: 'unknown',
        badgeLabel: '',
        fullLabel: '',
        badgeCls: '',
        multLabel: '',
        materialKey: 'unknown',
        isUnsplitUltra: false,
        isPaid: false,
        unknown: true
      };
    }

    const base = resolveVisualTierMeta(specKey, core);
    const fullLabelMap = {
      free: 'Free',
      plus: 'Google AI Plus',
      pro: 'Google AI Pro',
      ultra: 'Google AI Ultra',
      ultra_5x: 'Google AI Ultra 5x',
      ultra_20x: 'Google AI Ultra 20x',
      team_standard: 'Team Standard',
      team_premium: 'Team Premium',
      enterprise: 'Gemini Enterprise',
      payg: 'Workspace Pay-As-You-Go'
    };
    const isPaid = base.specKey !== 'free' && base.visualTier !== 'free';
    return {
      ...base,
      fullLabel: fullLabelMap[base.specKey] || base.badgeLabel,
      isPaid,
      unknown: false
    };
  }

  function applyTierBadgeToElement(node, meta, prefsInput, opts = {}) {
    if (!node || !meta) return false;
    const effPrefs = normalizePlanUiPrefs(prefsInput || latestPlanUiPrefs);
    if (meta.unknown || !meta.badgeLabel) {
      node.classList?.remove?.('ag-pt-tier-badge', 'ag-plan-tier-badge');
      node.removeAttribute?.('data-tier');
      node.removeAttribute?.('data-tier-badge');
      node.removeAttribute?.('data-plan-spec');
      node.removeAttribute?.('data-platinum-preset');
      node.removeAttribute?.('data-gold-preset');
      return false;
    }
    node.classList?.add?.('ag-pt-tier-badge', 'ag-plan-tier-badge');
    node.setAttribute?.('data-tier', meta.visualTier);
    node.setAttribute?.('data-tier-badge', meta.visualTier);
    node.setAttribute?.('data-plan-spec', meta.specKey);
    node.setAttribute?.('data-platinum-preset', effPrefs.platinumPreset);
    node.setAttribute?.('data-gold-preset', effPrefs.goldPreset);
    if (opts.updateText !== false) {
      node.textContent = opts.label || meta.badgeLabel;
    }
    if (opts.updateTitle !== false && (opts.title || meta.fullLabel || meta.badgeLabel)) {
      node.title = opts.title || meta.fullLabel || meta.badgeLabel;
    }
    return true;
  }

  function buildMetallicTierBadgeCss(opts = {}) {
    const scope = opts && typeof opts.scope === 'string' && opts.scope.trim() ? `${opts.scope.trim()} ` : '';
    const lightRoot = opts && typeof opts.lightScope === 'string' && opts.lightScope.trim()
      ? opts.lightScope.trim()
      : ':host([data-theme="light"]:not([data-panel-tone="dark"])), :host([data-panel-tone="light"])';
    const bSel = `${scope}.ag-plan-tier-badge`;
    const lightRoots = lightRoot.split(',').map((s) => s.trim()).filter(Boolean);
    const lightFor = (suffix) => lightRoots
      .map((r) => `${r} ${bSel}${suffix}`)
      .concat([`${bSel}[data-theme="light"]${suffix}`])
      .join(',\n      ');
    return `
      ${bSel}[data-tier="free"] {
        --t-glow: rgba(148, 163, 184, 0.16);
        --t-badge-bg: linear-gradient(135deg, #3b404c 0%, #525866 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(148, 163, 184, 0.30);
        --t-badge-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.16);
      }
      ${lightFor('[data-tier="free"]')} {
        --t-glow: rgba(100, 107, 122, 0.10);
        --t-badge-bg: linear-gradient(135deg, #e5e9f2 0%, #cbd3e2 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(100, 107, 122, 0.30);
        --t-badge-shadow: none;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.94);
      }
      ${bSel}[data-tier="pro"] {
        --t-glow: rgba(99, 102, 241, 0.30);
        --t-badge-bg: linear-gradient(135deg, #2563eb 0%, #4f46e5 48%, #7c3aed 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(196, 181, 253, 0.32);
        --t-badge-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
        --t-inset: inset 0 1px 0 rgba(196, 181, 253, 0.42);
      }
      ${lightFor('[data-tier="pro"]')} {
        --t-glow: rgba(79, 70, 229, 0.16);
        --t-badge-bg: linear-gradient(135deg, #dbeafe 0%, #c7d2fe 48%, #ddd6fe 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(79, 70, 229, 0.34);
        --t-badge-shadow: none;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.92);
      }
      ${bSel}[data-tier="ultra5"],
      ${bSel}[data-tier="ultra5"][data-platinum-preset="warm18k"] {
        --t-glow: rgba(236, 224, 200, 0.24);
        --t-badge-bg: linear-gradient(125deg, #8b7d68 0%, #6d6150 38%, #544a3c 72%, #7d705d 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(255, 252, 244, 0.30);
        --t-badge-shadow: 0 1px 2px rgba(0, 0, 0, 0.34);
        --t-inset: inset 0 1px 0 rgba(255, 252, 244, 0.42), inset 0 -1px 0 rgba(30, 25, 18, 0.36);
      }
      ${lightFor('[data-tier="ultra5"]')},
      ${lightFor('[data-tier="ultra5"][data-platinum-preset="warm18k"]')} {
        --t-glow: rgba(182, 168, 146, 0.22);
        --t-badge-bg: linear-gradient(125deg, #ede4d3 0%, #fffdf7 34%, #cfc2ab 68%, #f3ede2 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(154, 138, 112, 0.48);
        --t-badge-shadow: none;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.96), inset 0 -1px 0 rgba(154, 138, 112, 0.24);
      }
      ${bSel}[data-tier="ultra5"][data-platinum-preset="pt950"] {
        --t-glow: rgba(235, 231, 223, 0.22);
        --t-badge-bg: linear-gradient(125deg, #7e7b75 0%, #63605b 42%, #4a4844 74%, #74716b 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(255, 253, 251, 0.30);
        --t-badge-shadow: 0 1px 2px rgba(0, 0, 0, 0.34);
        --t-inset: inset 0 1px 0 rgba(255, 253, 251, 0.42), inset 0 -1px 0 rgba(28, 26, 24, 0.34);
      }
      ${lightFor('[data-tier="ultra5"][data-platinum-preset="pt950"]')} {
        --t-glow: rgba(168, 161, 150, 0.18);
        --t-badge-bg: linear-gradient(125deg, #ebe7df 0%, #fffdfb 35%, #cfc9be 70%, #f5f2ec 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(140, 134, 124, 0.44);
        --t-badge-shadow: none;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.98), inset 0 -1px 0 rgba(140, 134, 124, 0.22);
      }
      ${bSel}[data-tier="ultra5"][data-platinum-preset="champagnePt"] {
        --t-glow: rgba(211, 190, 155, 0.26);
        --t-badge-bg: linear-gradient(125deg, #917b58 0%, #746041 40%, #584830 74%, #826d4c 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(255, 249, 235, 0.30);
        --t-badge-shadow: 0 1px 2px rgba(0, 0, 0, 0.34);
        --t-inset: inset 0 1px 0 rgba(255, 249, 235, 0.42), inset 0 -1px 0 rgba(36, 28, 16, 0.36);
      }
      ${lightFor('[data-tier="ultra5"][data-platinum-preset="champagnePt"]')} {
        --t-glow: rgba(186, 162, 120, 0.22);
        --t-badge-bg: linear-gradient(125deg, #ede0c8 0%, #fff9eb 35%, #d3be9b 70%, #f6ebd4 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(166, 142, 102, 0.48);
        --t-badge-shadow: none;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.96), inset 0 -1px 0 rgba(166, 142, 102, 0.26);
      }
      ${bSel}[data-tier="ultra20"],
      ${bSel}[data-tier="ultra20"][data-gold-preset="rose"] {
        --t-glow: rgba(196, 181, 253, 0.30);
        --t-badge-bg: linear-gradient(125deg, #be3e6c 0%, #c67b2e 34%, #7c3aed 68%, #0f8678 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(253, 230, 138, 0.38);
        --t-badge-shadow: 0 1px 2px rgba(0, 0, 0, 0.32);
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.40);
      }
      ${lightFor('[data-tier="ultra20"]')},
      ${lightFor('[data-tier="ultra20"][data-gold-preset="rose"]')} {
        --t-glow: rgba(190, 62, 108, 0.16);
        --t-badge-bg: linear-gradient(125deg, #f9a8d4 0%, #fde68a 30%, #c4b5fd 68%, #99f6e4 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(190, 62, 108, 0.34);
        --t-badge-shadow: none;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.72);
      }
      ${bSel}[data-tier="ultra20"][data-gold-preset="champagne"] {
        --t-glow: rgba(248, 187, 208, 0.28);
        --t-badge-bg: linear-gradient(125deg, #b87624 0%, #c84b82 34%, #4f46e5 68%, #0e7490 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(255, 228, 181, 0.38);
        --t-badge-shadow: 0 1px 2px rgba(0, 0, 0, 0.32);
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.40);
      }
      ${lightFor('[data-tier="ultra20"][data-gold-preset="champagne"]')} {
        --t-glow: rgba(180, 116, 36, 0.16);
        --t-badge-bg: linear-gradient(125deg, #ffe4b5 0%, #f8bbd0 34%, #c5cae9 68%, #b2ebf2 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(180, 116, 36, 0.34);
        --t-badge-shadow: none;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.72);
      }
      ${bSel}[data-tier="ultra20"][data-gold-preset="neon"] {
        --t-glow: rgba(56, 189, 248, 0.28);
        --t-badge-bg: linear-gradient(125deg, #be185d 0%, #b45309 34%, #0284c7 68%, #6d28d9 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(251, 191, 36, 0.38);
        --t-badge-shadow: 0 1px 2px rgba(0, 0, 0, 0.32);
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.40);
      }
      ${lightFor('[data-tier="ultra20"][data-gold-preset="neon"]')} {
        --t-glow: rgba(190, 24, 93, 0.16);
        --t-badge-bg: linear-gradient(125deg, #f472b6 0%, #fbbf24 34%, #38bdf8 68%, #a78bfa 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(190, 24, 93, 0.34);
        --t-badge-shadow: none;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.70);
      }
      ${bSel} {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 999px;
        border: 1px solid var(--t-badge-bd, transparent);
        font-weight: 500;
        letter-spacing: 0.04em;
        white-space: nowrap;
        overflow: hidden;
        flex-shrink: 0;
        background: var(--t-badge-bg);
        color: var(--t-badge-fg);
        text-shadow: var(--t-badge-shadow, none);
        box-shadow: var(--t-inset), 0 2px 10px var(--t-glow);
      }
      ${bSel}[data-tier="ultra5"]::before,
      ${bSel}[data-tier="ultra20"]::before {
        content: "";
        position: absolute;
        inset: 0;
        background: repeating-linear-gradient(118deg, rgba(255, 250, 240, 0.24) 0 1px, transparent 1px 3px);
        pointer-events: none;
      }
      ${bSel}::after {
        content: "";
        position: absolute;
        top: -40%;
        left: -65%;
        width: 48%;
        height: 180%;
        background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.82), transparent);
        transform: skewX(-24deg);
        opacity: 0;
        pointer-events: none;
      }
      ${bSel}:hover::after,
      ${bSel}.is-glint::after {
        animation: ag-pt-metal-glint 740ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
      }
      @keyframes ag-pt-metal-glint {
        0% { left: -65%; opacity: 0; }
        24% { opacity: 0.96; }
        100% { left: 138%; opacity: 0; }
      }
      @media (prefers-reduced-motion: reduce) {
        ${bSel}:hover::after,
        ${bSel}.is-glint::after {
          animation: none !important;
        }
      }
    `;
  }

  const MAX_SAFE_PLAN_AMOUNT = 10000000;

  function sanitizeMoneyAmount(raw, opts = {}) {
    if (raw === null || raw === undefined) return null;
    const str = String(raw).replace(/,/g, '').trim();
    if (!str) return null;
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(str)) return null;
    const n = Number(str);
    if (!Number.isFinite(n) || n < 0) return null;
    const maxCap = Number.isFinite(Number(opts.max)) && Number(opts.max) > 0
      ? Number(opts.max)
      : MAX_SAFE_PLAN_AMOUNT;
    const clamped = Math.min(n, maxCap);
    if (clamped === 0) return 0;
    return Number(clamped.toFixed(2));
  }

  function roundCurrencyAmount(val, currencyCode) {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return null;
    const safe = Math.min(n, MAX_SAFE_PLAN_AMOUNT);
    if (safe === 0) return 0;
    const zeroDecimalCurrencies = new Set(['JPY', 'KRW', 'VND', 'IDR', 'CLP', 'COP', 'HUF', 'TWD', 'INR', 'NGN', 'PKR', 'ARS', 'KES']);
    if (zeroDecimalCurrencies.has(String(currencyCode || '').toUpperCase())) {
      if (safe >= 1000) return Math.round(safe / 10) * 10;
      return Math.round(safe);
    }
    return Number(safe.toFixed(2));
  }

  function formatCompactMoneyNumber(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return '';
    const safe = Math.min(n, MAX_SAFE_PLAN_AMOUNT);
    if (safe === 0) return '0';
    if (Math.abs(safe - Math.round(safe)) < 0.005) {
      return Math.round(safe).toLocaleString('en-US');
    }
    return safe.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatPlainMoneyNumber(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return '';
    const safe = Math.min(n, MAX_SAFE_PLAN_AMOUNT);
    if (safe === 0) return '0';
    return Math.abs(safe - Math.round(safe)) < 0.005 ? String(Math.round(safe)) : safe.toFixed(2);
  }

  function calcPlanPriceForCountryAndCurrency(core, countryQuery, targetCurrencyCode, specKey) {
    const sk = String(specKey || 'pro').trim().toLowerCase();
    const regionCatalog = findCatalogRegion(countryQuery);
    const corePreset = (core && typeof core.findRegionPreset === 'function' && countryQuery)
      ? core.findRegionPreset(countryQuery)
      : null;

    let curCode = String(targetCurrencyCode || corePreset?.currency || regionCatalog?.curCode || 'USD').trim().toUpperCase();
    if (curCode === 'NTD') curCode = 'TWD';
    const curSymbol = core?.CURRENCY_SYMBOLS?.[curCode]
      || (regionCatalog && regionCatalog.curCode === curCode ? regionCatalog.curSym : null)
      || findCatalogByCurrency(curCode)?.curSym
      || '$';

    if (sk === 'free') {
      return {
        available: true,
        isFree: true,
        isUnsplitUltra: false,
        amount: 0,
        cnyAmount: 0,
        currency: curCode,
        symbol: curSymbol,
        baseCurrency: corePreset?.currency || curCode,
        isIndependentCurrency: Boolean(corePreset && corePreset.currency && corePreset.currency !== curCode),
        source: corePreset ? 'preset_region' : 'official_reference'
      };
    }

    if (sk === 'ultra') {
      return {
        available: false,
        isFree: false,
        isUnsplitUltra: true,
        amount: null,
        cnyAmount: null,
        currency: curCode,
        symbol: curSymbol,
        baseCurrency: corePreset?.currency || 'USD',
        isIndependentCurrency: Boolean(corePreset && corePreset.currency && corePreset.currency !== curCode),
        source: 'unknown'
      };
    }

    const refLookup = (core && typeof core.getRegionPlanReferencePrice === 'function')
      ? core.getRegionPlanReferencePrice(corePreset || countryQuery || null, sk)
      : null;

    if (!refLookup || !refLookup.available || refLookup.monthlyPrice === null || refLookup.monthlyPrice === undefined) {
      return {
        available: false,
        isFree: false,
        isUnsplitUltra: false,
        amount: null,
        cnyAmount: null,
        currency: curCode,
        symbol: curSymbol,
        baseCurrency: corePreset?.currency || curCode,
        isIndependentCurrency: Boolean(corePreset && corePreset.currency && corePreset.currency !== curCode),
        source: 'unknown'
      };
    }

    const baseAmount = Number(refLookup.monthlyPrice);
    if (!Number.isFinite(baseAmount) || baseAmount < 0) {
      return {
        available: false,
        isFree: false,
        isUnsplitUltra: false,
        amount: null,
        cnyAmount: null,
        currency: curCode,
        symbol: curSymbol,
        baseCurrency: corePreset?.currency || curCode,
        isIndependentCurrency: Boolean(corePreset && corePreset.currency && corePreset.currency !== curCode),
        source: 'unknown'
      };
    }
    const baseCurrency = String(refLookup.currency || corePreset?.currency || 'USD').toUpperCase();
    const isIndependentCurrency = Boolean(baseCurrency && curCode && baseCurrency !== curCode);

    let finalAmount = Math.min(baseAmount, MAX_SAFE_PLAN_AMOUNT);
    if (isIndependentCurrency && core && typeof core.convertCurrency === 'function') {
      const converted = core.convertCurrency(baseAmount, baseCurrency, curCode, corePreset?.id || null);
      if (converted !== null && Number.isFinite(Number(converted)) && Number(converted) >= 0) {
        const rounded = roundCurrencyAmount(converted, curCode);
        if (rounded !== null) finalAmount = rounded;
      }
    }

    let cnyAmount = null;
    if (core && typeof core.convertToCNY === 'function') {
      const rawCny = core.convertToCNY(finalAmount, curCode, isIndependentCurrency ? null : (corePreset?.id || null));
      if (rawCny !== null && Number.isFinite(Number(rawCny)) && Number(rawCny) >= 0) {
        cnyAmount = Number(Math.min(Number(rawCny), MAX_SAFE_PLAN_AMOUNT * 10).toFixed(1));
      }
    }

    return {
      available: true,
      isFree: finalAmount === 0,
      isUnsplitUltra: false,
      amount: finalAmount,
      cnyAmount: cnyAmount !== null && Number.isFinite(Number(cnyAmount)) ? Number(Number(cnyAmount).toFixed(1)) : null,
      currency: curCode,
      symbol: curSymbol,
      baseCurrency,
      baseAmount,
      isIndependentCurrency,
      source: isIndependentCurrency ? 'preset_converted' : (refLookup.source || 'preset_region')
    };
  }

  function isCrossRegionState(accountRegionVal, subscriptionCountryVal) {
    const acc = findCatalogRegion(accountRegionVal);
    const sub = findCatalogRegion(subscriptionCountryVal);
    if (!acc || acc.code === 'AUTO') return false;
    if (!sub || sub.code === 'AUTO') return false;
    return acc.code !== sub.code;
  }

  function isIndependentCurrencyState(subscriptionCountryVal, subscriptionCurrencyVal, core) {
    if (!subscriptionCountryVal || !subscriptionCurrencyVal) return false;
    const subCatalog = findCatalogRegion(subscriptionCountryVal);
    const corePreset = core?.findRegionPreset ? core.findRegionPreset(subscriptionCountryVal) : null;
    const baseCur = String(corePreset?.currency || (subCatalog && subCatalog.code !== 'AUTO' ? subCatalog.curCode : '') || '').toUpperCase();
    let cur = String(subscriptionCurrencyVal || '').trim().toUpperCase();
    if (cur === 'NTD') cur = 'TWD';
    if (!baseCur || !cur) return false;
    return baseCur !== cur;
  }

  function buildTierOptionDisplayMeta(tierValue, planStatus, core, lang) {
    const copy = getPlanRedesignCopy(lang);
    const ps = planStatus && typeof planStatus === 'object' ? planStatus : {};
    const subCountry = ps.subscriptionCountry || ps.subscriptionRegion || ps.region || '';
    const subCurrency = ps.subscriptionCurrency || ps.currency || 'USD';
    const val = String(tierValue || 'auto').trim().toLowerCase();

    if (val === 'auto') {
      return {
        badgeText: 'AUTO',
        badgeCls: 'ag-pt-badge-free',
        priceText: copy.tierAutoSub,
        materialText: copy.tierAutoSub
      };
    }

    const visual = resolveVisualTierMeta(val, core);
    const calc = calcPlanPriceForCountryAndCurrency(core, subCountry, subCurrency, visual.specKey);
    let priceText = '';
    if (calc.isUnsplitUltra) {
      priceText = `$99.99–$199.99${copy.perMonth}`;
    } else if (calc.isFree) {
      priceText = `${calc.symbol}0${copy.perMonth} · ${copy.freeBadgeSuffix}`;
    } else if (calc.available && calc.amount !== null) {
      priceText = `${calc.symbol}${formatCompactMoneyNumber(calc.amount)}${copy.perMonth}`;
    } else {
      priceText = copy.tierUnsetRange;
    }

    const matName = copy.materials?.[visual.materialKey] || '';
    const subText = visual.isUnsplitUltra
      ? copy.tierUnsetSub
      : copy.tierSubQuota.replace('{mult}', visual.multLabel).replace('{material}', matName);

    return {
      badgeText: visual.badgeLabel,
      badgeCls: visual.badgeCls,
      priceText,
      materialText: subText,
      visualTier: visual.visualTier
    };
  }

  function buildPlanRedesignCss() {
    return `
      /* Four-tier material tokens (neutral charcoal dark & pearl white light) */
      :host,
      .ag-plan-theme-scope,
      #plan-summary-bar,
      #plan-detail-card,
      #plan-multiplier-bar,
      .ag-plan-wheel-floating {
        --ag-pt-bg-card: var(--ag-panel-card, var(--ag-host-card, #161618));
        --ag-pt-bg-elev: var(--ag-panel-elevated, var(--ag-host-surface-elevated, #1e1e20));
        --ag-pt-bg-input: var(--ag-panel-inset, var(--ag-host-surface-inset, #222224));
        --ag-pt-border: var(--ag-host-border, rgba(255, 255, 255, 0.09));
        --ag-pt-border-strong: color-mix(in srgb, var(--ag-host-fg, #ffffff) 16%, transparent);
        --ag-pt-text-1: var(--ag-host-fg, #f4f4f4);
        --ag-pt-text-2: var(--ag-host-fg-muted, #b8b8bc);
        --ag-pt-text-3: color-mix(in srgb, var(--ag-host-fg-muted, #85858a) 78%, transparent);
        --ag-pt-wheel-bg: var(--ag-panel-elevated, var(--ag-host-surface-elevated, #161616));
        --ag-pt-wheel-fade: color-mix(in srgb, var(--ag-panel-elevated, var(--ag-host-surface-elevated, #161616)) 96%, transparent);
        --ag-pt-wheel-pill: var(--ag-panel-surface, var(--ag-host-surface, #222222));
        --ag-pt-shadow-pop: 0 24px 56px rgba(0, 0, 0, 0.64), 0 6px 18px rgba(0, 0, 0, 0.36);
        --ag-pt-green-bg: rgba(16, 185, 129, 0.14);
        --ag-pt-green-bd: rgba(52, 211, 153, 0.36);
        --ag-pt-green-fg: #34d399;
      }

      :host([data-theme="light"]:not([data-panel-tone="dark"])),
      :host([data-panel-tone="light"]),
      :host([data-theme="light"]:not([data-panel-tone="dark"])) #plan-summary-bar,
      :host([data-panel-tone="light"]) #plan-summary-bar,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) #plan-detail-card,
      :host([data-panel-tone="light"]) #plan-detail-card,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) #plan-multiplier-bar,
      :host([data-panel-tone="light"]) #plan-multiplier-bar,
      .ag-plan-wheel-floating[data-theme="light"]:not([data-panel-tone="dark"]),
      .ag-plan-wheel-floating[data-panel-tone="light"] {
        --ag-pt-bg-card: var(--ag-panel-card, var(--ag-host-card, #ffffff));
        --ag-pt-bg-elev: var(--ag-panel-surface, var(--ag-host-surface, #f5f5f7));
        --ag-pt-bg-input: var(--ag-panel-inset, var(--ag-host-surface-inset, #f4f4f6));
        --ag-pt-border: var(--ag-host-border, rgba(17, 17, 17, 0.09));
        --ag-pt-border-strong: color-mix(in srgb, var(--ag-host-fg, #111111) 16%, transparent);
        --ag-pt-text-1: var(--ag-host-fg, #111111);
        --ag-pt-text-2: var(--ag-host-fg-muted, #4b4b52);
        --ag-pt-text-3: color-mix(in srgb, var(--ag-host-fg-muted, #76767e) 76%, transparent);
        --ag-pt-wheel-bg: var(--ag-panel-elevated, var(--ag-host-surface-elevated, #ffffff));
        --ag-pt-wheel-fade: color-mix(in srgb, var(--ag-panel-elevated, var(--ag-host-surface-elevated, #ffffff)) 97%, transparent);
        --ag-pt-wheel-pill: var(--ag-panel-card, var(--ag-host-card, #ffffff));
        --ag-pt-shadow-pop: 0 22px 50px rgba(17, 17, 17, 0.14), 0 4px 14px rgba(17, 17, 17, 0.07);
        --ag-pt-green-bg: rgba(16, 185, 129, 0.10);
        --ag-pt-green-bd: rgba(16, 185, 129, 0.32);
        --ag-pt-green-fg: #047857;
      }

      /* 1. FREE: Matte graphite */
      [data-tier="free"] {
        --t-accent: #8e94a3;
        --t-text: #c4c8d2;
        --t-soft: rgba(142, 148, 163, 0.13);
        --t-bd: rgba(142, 148, 163, 0.30);
        --t-glow: rgba(142, 148, 163, 0.12);
        --t-grad: linear-gradient(135deg, #8e94a3 0%, #b8becb 52%, #646b7a 100%);
        --t-bd-grad: linear-gradient(135deg, #646b7a, #9ca3b2, #646b7a);
        --t-ring: conic-gradient(from 0deg, #646b7a, #adb4c2, #767d8d, #646b7a);
        --t-badge-bg: linear-gradient(135deg, #3b404c 0%, #525866 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(255, 255, 255, 0.08);
        --t-cap-bg: #161616;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.10);
        --t-sheen: rgba(255, 255, 255, 0.32);
        --t-banner-bd: rgba(142, 148, 163, 0.24);
        --t-banner-glow: rgba(142, 148, 163, 0.05);
      }
      :host([data-theme="light"]:not([data-panel-tone="dark"])) [data-tier="free"],
      :host([data-panel-tone="light"]) [data-tier="free"],
      [data-theme="light"][data-tier="free"] {
        --t-accent: #646b7a;
        --t-text: #475062;
        --t-soft: rgba(100, 107, 122, 0.10);
        --t-bd: rgba(100, 107, 122, 0.28);
        --t-glow: rgba(100, 107, 122, 0.10);
        --t-grad: linear-gradient(135deg, #475062 0%, #646b7a 52%, #3f4656 100%);
        --t-bd-grad: linear-gradient(135deg, #9ca3b2, #646b7a, #9ca3b2);
        --t-ring: conic-gradient(from 0deg, #646b7a, #9ca3b2, #475062, #646b7a);
        --t-badge-bg: linear-gradient(135deg, #e5e9f2 0%, #cbd3e2 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(100, 107, 122, 0.24);
        --t-cap-bg: #f8f9fc;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.94);
        --t-sheen: rgba(255, 255, 255, 0.72);
        --t-banner-bd: rgba(100, 107, 122, 0.24);
        --t-banner-glow: rgba(100, 107, 122, 0.05);
      }

      /* 2. PRO 1x: Electric blue to violet gradient */
      [data-tier="pro"] {
        --t-accent: #60a5fa;
        --t-text: #c4b5fd;
        --t-soft: rgba(96, 165, 250, 0.15);
        --t-bd: rgba(167, 139, 250, 0.56);
        --t-glow: rgba(99, 102, 241, 0.30);
        --t-grad: linear-gradient(135deg, #3b82f6 0%, #6366f1 38%, #a78bfa 76%, #c4b5fd 100%);
        --t-bd-grad: linear-gradient(135deg, #3b82f6 0%, #6366f1 38%, #a78bfa 76%, #c4b5fd 100%);
        --t-ring: conic-gradient(from 210deg, #3b82f6, #6366f1, #a78bfa, #c4b5fd, #3b82f6);
        --t-badge-bg: linear-gradient(135deg, #2563eb 0%, #4f46e5 48%, #7c3aed 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(196, 181, 253, 0.26);
        --t-cap-bg: #181818;
        --t-inset: inset 0 1px 0 rgba(196, 181, 253, 0.42);
        --t-sheen: rgba(216, 180, 254, 0.92);
        --t-banner-bd: rgba(139, 92, 246, 0.42);
        --t-banner-glow: rgba(59, 130, 246, 0.14);
      }
      :host([data-theme="light"]:not([data-panel-tone="dark"])) [data-tier="pro"],
      :host([data-panel-tone="light"]) [data-tier="pro"],
      [data-theme="light"][data-tier="pro"] {
        --t-accent: #3b82f6;
        --t-text: #4338ca;
        --t-soft: rgba(99, 102, 241, 0.10);
        --t-bd: rgba(99, 102, 241, 0.42);
        --t-glow: rgba(79, 70, 229, 0.18);
        --t-grad: linear-gradient(135deg, #2563eb 0%, #4f46e5 52%, #7c3aed 100%);
        --t-bd-grad: linear-gradient(135deg, #2563eb 0%, #4f46e5 52%, #7c3aed 100%);
        --t-ring: conic-gradient(from 210deg, #2563eb, #4f46e5, #7c3aed, #60a5fa, #2563eb);
        --t-badge-bg: linear-gradient(135deg, #dbeafe 0%, #c7d2fe 48%, #ddd6fe 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(99, 102, 241, 0.30);
        --t-cap-bg: #f8f9ff;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.96);
        --t-sheen: rgba(255, 255, 255, 0.92);
        --t-banner-bd: rgba(99, 102, 241, 0.30);
        --t-banner-glow: rgba(59, 130, 246, 0.07);
      }

      /* 3. ULTRA 5x: 18K brushed white gold (warm18k / pt950 / champagnePt) */
      [data-tier="ultra5"],
      [data-tier="ultra5"][data-platinum-preset="warm18k"] {
        --t-accent: #f3ede2;
        --t-text: #faf5eb;
        --t-soft: rgba(236, 224, 200, 0.14);
        --t-bd: rgba(221, 210, 190, 0.58);
        --t-glow: rgba(236, 224, 200, 0.28);
        --t-grad: linear-gradient(125deg, #fffdf7 0%, #f3ede2 26%, #ddd2be 50%, #b6a892 76%, #7c705f 100%);
        --t-bd-grad: linear-gradient(125deg, #fffdf7 0%, #f3ede2 26%, #ddd2be 50%, #b6a892 76%, #7c705f 100%);
        --t-ring: conic-gradient(from 190deg, #7c705f, #ddd2be, #fffdf7, #f3ede2, #b6a892, #7c705f);
        --t-badge-bg: linear-gradient(125deg, #8b7d68 0%, #6d6150 38%, #544a3c 72%, #7d705d 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(255, 252, 244, 0.28);
        --t-cap-bg: #191919;
        --t-inset: inset 0 1px 0 rgba(255, 252, 244, 0.68), inset 0 -1px 0 rgba(124, 112, 95, 0.34);
        --t-sheen: rgba(255, 252, 244, 0.96);
        --t-banner-bd: rgba(221, 210, 190, 0.38);
        --t-banner-glow: rgba(236, 224, 200, 0.11);
      }
      :host([data-theme="light"]:not([data-panel-tone="dark"])) [data-tier="ultra5"],
      :host([data-panel-tone="light"]) [data-tier="ultra5"],
      :host([data-theme="light"]:not([data-panel-tone="dark"])) [data-tier="ultra5"][data-platinum-preset="warm18k"],
      :host([data-panel-tone="light"]) [data-tier="ultra5"][data-platinum-preset="warm18k"],
      [data-theme="light"][data-tier="ultra5"],
      [data-theme="light"][data-tier="ultra5"][data-platinum-preset="warm18k"] {
        --t-accent: #786b59;
        --t-text: #2e271e;
        --t-soft: rgba(154, 138, 112, 0.13);
        --t-bd: rgba(154, 138, 112, 0.48);
        --t-glow: rgba(182, 168, 146, 0.22);
        --t-grad: linear-gradient(125deg, #4a4135 0%, #786b59 34%, #2e271e 68%, #6c5e4c 100%);
        --t-bd-grad: linear-gradient(125deg, #8b7d68 0%, #efe7d8 36%, #594e3f 68%, #cfc2ab 100%);
        --t-ring: conic-gradient(from 190deg, #594e3f, #cfc2ab, #fffdf7, #8b7d68, #4a4135, #594e3f);
        --t-badge-bg: linear-gradient(125deg, #ede4d3 0%, #fffdf7 34%, #cfc2ab 68%, #f3ede2 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(154, 138, 112, 0.46);
        --t-cap-bg: #fdfbf6;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.96), inset 0 -1px 0 rgba(154, 138, 112, 0.24);
        --t-sheen: rgba(255, 252, 244, 0.96);
        --t-banner-bd: rgba(154, 138, 112, 0.36);
        --t-banner-glow: rgba(182, 168, 146, 0.10);
      }

      [data-tier="ultra5"][data-platinum-preset="pt950"] {
        --t-accent: #ebe7df;
        --t-text: #fcfaf6;
        --t-soft: rgba(235, 231, 223, 0.14);
        --t-bd: rgba(207, 201, 190, 0.58);
        --t-glow: rgba(235, 231, 223, 0.24);
        --t-grad: linear-gradient(125deg, #fffdfb 0%, #ebe7df 30%, #cfc9be 64%, #a8a196 100%);
        --t-bd-grad: linear-gradient(125deg, #fffdfb 0%, #ebe7df 30%, #cfc9be 64%, #a8a196 100%);
        --t-ring: conic-gradient(from 190deg, #a8a196, #ebe7df, #fffdfb, #cfc9be, #a8a196);
        --t-badge-bg: linear-gradient(125deg, #7e7b75 0%, #63605b 42%, #4a4844 74%, #74716b 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(255, 253, 251, 0.30);
        --t-cap-bg: #191919;
        --t-inset: inset 0 1px 0 rgba(255, 253, 251, 0.74), inset 0 -1px 0 rgba(168, 161, 150, 0.32);
        --t-sheen: rgba(255, 255, 255, 0.98);
        --t-banner-bd: rgba(207, 201, 190, 0.36);
        --t-banner-glow: rgba(235, 231, 223, 0.09);
      }
      :host([data-theme="light"]:not([data-panel-tone="dark"])) [data-tier="ultra5"][data-platinum-preset="pt950"],
      :host([data-panel-tone="light"]) [data-tier="ultra5"][data-platinum-preset="pt950"],
      [data-theme="light"][data-tier="ultra5"][data-platinum-preset="pt950"] {
        --t-accent: #686259;
        --t-text: #2c2925;
        --t-soft: rgba(140, 134, 124, 0.11);
        --t-bd: rgba(140, 134, 124, 0.44);
        --t-glow: rgba(168, 161, 150, 0.18);
        --t-grad: linear-gradient(125deg, #43403b 0%, #7a746b 34%, #2c2925 68%, #686259 100%);
        --t-bd-grad: linear-gradient(125deg, #7a746b 0%, #ebe7df 36%, #504c46 68%, #cfc9be 100%);
        --t-ring: conic-gradient(from 190deg, #504c46, #cfc9be, #fffdfb, #7a746b, #43403b, #504c46);
        --t-badge-bg: linear-gradient(125deg, #ebe7df 0%, #fffdfb 35%, #cfc9be 70%, #f5f2ec 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(140, 134, 124, 0.42);
        --t-cap-bg: #fefdfb;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.98), inset 0 -1px 0 rgba(140, 134, 124, 0.22);
        --t-sheen: rgba(255, 255, 255, 0.96);
        --t-banner-bd: rgba(140, 134, 124, 0.32);
        --t-banner-glow: rgba(168, 161, 150, 0.09);
      }

      [data-tier="ultra5"][data-platinum-preset="champagnePt"] {
        --t-accent: #ede0c8;
        --t-text: #fcf5e7;
        --t-soft: rgba(237, 224, 200, 0.15);
        --t-bd: rgba(211, 190, 155, 0.62);
        --t-glow: rgba(211, 190, 155, 0.30);
        --t-grad: linear-gradient(125deg, #fff9eb 0%, #ede0c8 30%, #d3be9b 64%, #9f8a68 100%);
        --t-bd-grad: linear-gradient(125deg, #fff9eb 0%, #ede0c8 30%, #d3be9b 64%, #9f8a68 100%);
        --t-ring: conic-gradient(from 190deg, #9f8a68, #ede0c8, #fff9eb, #d3be9b, #9f8a68);
        --t-badge-bg: linear-gradient(125deg, #917b58 0%, #746041 40%, #584830 74%, #826d4c 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(255, 249, 235, 0.28);
        --t-cap-bg: #1a1a1a;
        --t-inset: inset 0 1px 0 rgba(255, 249, 235, 0.74), inset 0 -1px 0 rgba(159, 138, 104, 0.36);
        --t-sheen: rgba(255, 250, 236, 0.96);
        --t-banner-bd: rgba(211, 190, 155, 0.40);
        --t-banner-glow: rgba(211, 190, 155, 0.12);
      }
      :host([data-theme="light"]:not([data-panel-tone="dark"])) [data-tier="ultra5"][data-platinum-preset="champagnePt"],
      :host([data-panel-tone="light"]) [data-tier="ultra5"][data-platinum-preset="champagnePt"],
      [data-theme="light"][data-tier="ultra5"][data-platinum-preset="champagnePt"] {
        --t-accent: #7a6648;
        --t-text: #382e20;
        --t-soft: rgba(166, 142, 102, 0.13);
        --t-bd: rgba(166, 142, 102, 0.48);
        --t-glow: rgba(186, 162, 120, 0.22);
        --t-grad: linear-gradient(125deg, #52432e 0%, #967e59 34%, #382e20 68%, #7d6849 100%);
        --t-bd-grad: linear-gradient(125deg, #967e59 0%, #ede0c8 36%, #615036 68%, #d3be9b 100%);
        --t-ring: conic-gradient(from 190deg, #615036, #d3be9b, #fff9eb, #967e59, #52432e, #615036);
        --t-badge-bg: linear-gradient(125deg, #ede0c8 0%, #fff9eb 35%, #d3be9b 70%, #f6ebd4 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(166, 142, 102, 0.46);
        --t-cap-bg: #fdfaf3;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.96), inset 0 -1px 0 rgba(166, 142, 102, 0.26);
        --t-sheen: rgba(255, 250, 236, 0.96);
        --t-banner-bd: rgba(166, 142, 102, 0.38);
        --t-banner-glow: rgba(186, 162, 120, 0.11);
      }

      /* 4. ULTRA 20x: Iridescent jewel gold (rose / champagne / neon) */
      [data-tier="ultra20"],
      [data-tier="ultra20"][data-gold-preset="rose"] {
        --t-accent: #f9a8d4;
        --t-text: #fff0f7;
        --t-soft: rgba(249, 168, 212, 0.15);
        --t-bd: rgba(253, 230, 138, 0.66);
        --t-glow: rgba(196, 181, 253, 0.32);
        --t-grad: linear-gradient(125deg, #f9a8d4 0%, #fde68a 30%, #c4b5fd 68%, #99f6e4 100%);
        --t-bd-grad: linear-gradient(125deg, #f9a8d4 0%, #fde68a 30%, #c4b5fd 68%, #99f6e4 100%);
        --t-ring: conic-gradient(from 180deg, #f9a8d4, #fde68a, #c4b5fd, #99f6e4, #f9a8d4);
        --t-badge-bg: linear-gradient(125deg, #be3e6c 0%, #c67b2e 34%, #7c3aed 68%, #0f8678 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(253, 230, 138, 0.30);
        --t-cap-bg: #181818;
        --t-inset: inset 0 1px 0 rgba(253, 230, 138, 0.54);
        --t-sheen: rgba(255, 250, 252, 0.96);
        --t-banner-bd: rgba(249, 168, 212, 0.38);
        --t-banner-glow: rgba(196, 181, 253, 0.13);
      }
      :host([data-theme="light"]:not([data-panel-tone="dark"])) [data-tier="ultra20"],
      :host([data-panel-tone="light"]) [data-tier="ultra20"],
      :host([data-theme="light"]:not([data-panel-tone="dark"])) [data-tier="ultra20"][data-gold-preset="rose"],
      :host([data-panel-tone="light"]) [data-tier="ultra20"][data-gold-preset="rose"],
      [data-theme="light"][data-tier="ultra20"],
      [data-theme="light"][data-tier="ultra20"][data-gold-preset="rose"] {
        --t-accent: #be3e6c;
        --t-text: #8c244b;
        --t-soft: rgba(190, 62, 108, 0.10);
        --t-bd: rgba(190, 62, 108, 0.44);
        --t-glow: rgba(190, 62, 108, 0.18);
        --t-grad: linear-gradient(125deg, #be3e6c 0%, #c67b2e 34%, #7c3aed 68%, #0f8678 100%);
        --t-bd-grad: linear-gradient(125deg, #be3e6c 0%, #c67b2e 34%, #7c3aed 68%, #0f8678 100%);
        --t-ring: conic-gradient(from 180deg, #be3e6c, #c67b2e, #7c3aed, #0f8678, #be3e6c);
        --t-badge-bg: linear-gradient(125deg, #f9a8d4 0%, #fde68a 30%, #c4b5fd 68%, #99f6e4 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(190, 62, 108, 0.32);
        --t-cap-bg: #fff8fa;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.96);
        --t-sheen: rgba(255, 255, 255, 0.94);
        --t-banner-bd: rgba(190, 62, 108, 0.30);
        --t-banner-glow: rgba(190, 62, 108, 0.06);
      }

      [data-tier="ultra20"][data-gold-preset="champagne"] {
        --t-accent: #ffe4b5;
        --t-text: #fff5e1;
        --t-soft: rgba(255, 228, 181, 0.14);
        --t-bd: rgba(255, 228, 181, 0.62);
        --t-glow: rgba(248, 187, 208, 0.30);
        --t-grad: linear-gradient(125deg, #ffe4b5 0%, #f8bbd0 34%, #c5cae9 68%, #b2ebf2 100%);
        --t-bd-grad: linear-gradient(125deg, #ffe4b5 0%, #f8bbd0 34%, #c5cae9 68%, #b2ebf2 100%);
        --t-ring: conic-gradient(from 180deg, #ffe4b5, #f8bbd0, #c5cae9, #b2ebf2, #ffe4b5);
        --t-badge-bg: linear-gradient(125deg, #b87624 0%, #c84b82 34%, #4f46e5 68%, #0e7490 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(255, 228, 181, 0.30);
        --t-cap-bg: #181818;
        --t-inset: inset 0 1px 0 rgba(255, 228, 181, 0.50);
        --t-sheen: rgba(255, 250, 240, 0.96);
        --t-banner-bd: rgba(255, 228, 181, 0.38);
        --t-banner-glow: rgba(255, 228, 181, 0.12);
      }
      :host([data-theme="light"]:not([data-panel-tone="dark"])) [data-tier="ultra20"][data-gold-preset="champagne"],
      :host([data-panel-tone="light"]) [data-tier="ultra20"][data-gold-preset="champagne"],
      [data-theme="light"][data-tier="ultra20"][data-gold-preset="champagne"] {
        --t-accent: #b47424;
        --t-text: #855215;
        --t-soft: rgba(180, 116, 36, 0.10);
        --t-bd: rgba(180, 116, 36, 0.42);
        --t-glow: rgba(180, 116, 36, 0.18);
        --t-grad: linear-gradient(125deg, #b87624 0%, #c84b82 34%, #4f46e5 68%, #0e7490 100%);
        --t-bd-grad: linear-gradient(125deg, #b87624 0%, #c84b82 34%, #4f46e5 68%, #0e7490 100%);
        --t-ring: conic-gradient(from 180deg, #b87624, #c84b82, #4f46e5, #0e7490, #b87624);
        --t-badge-bg: linear-gradient(125deg, #ffe4b5 0%, #f8bbd0 34%, #c5cae9 68%, #b2ebf2 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(180, 116, 36, 0.32);
        --t-cap-bg: #fffbf4;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.96);
        --t-sheen: rgba(255, 255, 255, 0.94);
        --t-banner-bd: rgba(180, 116, 36, 0.30);
        --t-banner-glow: rgba(180, 116, 36, 0.06);
      }

      [data-tier="ultra20"][data-gold-preset="neon"] {
        --t-accent: #f472b6;
        --t-text: #ffe6f4;
        --t-soft: rgba(244, 114, 182, 0.15);
        --t-bd: rgba(251, 191, 36, 0.64);
        --t-glow: rgba(56, 189, 248, 0.30);
        --t-grad: linear-gradient(125deg, #f472b6 0%, #fbbf24 34%, #38bdf8 68%, #a78bfa 100%);
        --t-bd-grad: linear-gradient(125deg, #f472b6 0%, #fbbf24 34%, #38bdf8 68%, #a78bfa 100%);
        --t-ring: conic-gradient(from 180deg, #f472b6, #fbbf24, #38bdf8, #a78bfa, #f472b6);
        --t-badge-bg: linear-gradient(125deg, #be185d 0%, #b45309 34%, #0284c7 68%, #6d28d9 100%);
        --t-badge-fg: #ffffff;
        --t-badge-bd: rgba(251, 191, 36, 0.32);
        --t-cap-bg: #181818;
        --t-inset: inset 0 1px 0 rgba(251, 191, 36, 0.50);
        --t-sheen: rgba(255, 255, 255, 0.96);
        --t-banner-bd: rgba(244, 114, 182, 0.38);
        --t-banner-glow: rgba(56, 189, 248, 0.13);
      }
      :host([data-theme="light"]:not([data-panel-tone="dark"])) [data-tier="ultra20"][data-gold-preset="neon"],
      :host([data-panel-tone="light"]) [data-tier="ultra20"][data-gold-preset="neon"],
      [data-theme="light"][data-tier="ultra20"][data-gold-preset="neon"] {
        --t-accent: #be185d;
        --t-text: #9d174d;
        --t-soft: rgba(190, 24, 93, 0.10);
        --t-bd: rgba(190, 24, 93, 0.44);
        --t-glow: rgba(190, 24, 93, 0.18);
        --t-grad: linear-gradient(125deg, #be185d 0%, #b45309 34%, #0284c7 68%, #6d28d9 100%);
        --t-bd-grad: linear-gradient(125deg, #be185d 0%, #b45309 34%, #0284c7 68%, #6d28d9 100%);
        --t-ring: conic-gradient(from 180deg, #be185d, #b45309, #0284c7, #6d28d9, #be185d);
        --t-badge-bg: linear-gradient(125deg, #f472b6 0%, #fbbf24 34%, #38bdf8 68%, #a78bfa 100%);
        --t-badge-fg: #141418;
        --t-badge-bd: rgba(190, 24, 93, 0.32);
        --t-cap-bg: #fff7fc;
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.96);
        --t-sheen: rgba(255, 255, 255, 0.94);
        --t-banner-bd: rgba(190, 24, 93, 0.30);
        --t-banner-glow: rgba(190, 24, 93, 0.06);
      }

      /* Summary banner, metallic badge & card top line */
      #plan-summary-bar[data-tier] {
        border-color: var(--t-banner-bd);
        box-shadow: 0 0 24px var(--t-banner-glow);
        transition: border-color 240ms ease, box-shadow 240ms ease;
      }
      #plan-summary-bar[data-tier] #plan-summary-text {
        background: var(--t-grad);
        -webkit-background-clip: text;
        background-clip: text;
        color: transparent;
        font-weight: 500;
      }
      .ag-pt-tier-badge,
      .ag-plan-tier-badge {
        position: relative;
        display: inline-flex;
        align-items: center;
        padding: 2px 8px;
        border-radius: 999px;
        border: 1px solid var(--t-badge-bd, transparent);
        font-size: 10px;
        font-weight: 500;
        letter-spacing: 0.04em;
        white-space: nowrap;
        overflow: hidden;
        flex-shrink: 0;
        background: var(--t-badge-bg);
        color: var(--t-badge-fg);
        box-shadow: var(--t-inset), 0 2px 10px var(--t-glow);
      }
      [data-tier="ultra5"] .ag-pt-tier-badge::before,
      [data-tier="ultra20"] .ag-pt-tier-badge::before,
      [data-tier="ultra5"] .ag-plan-tier-badge::before,
      [data-tier="ultra20"] .ag-plan-tier-badge::before,
      .ag-pt-tier-badge[data-tier="ultra5"]::before,
      .ag-pt-tier-badge[data-tier="ultra20"]::before,
      .ag-plan-tier-badge[data-tier="ultra5"]::before,
      .ag-plan-tier-badge[data-tier="ultra20"]::before,
      .ag-pt-badge-ultra5::before,
      .ag-pt-badge-ultra20::before {
        content: "";
        position: absolute;
        inset: 0;
        background: repeating-linear-gradient(118deg, rgba(255, 250, 240, 0.22) 0 1px, transparent 1px 3px);
        pointer-events: none;
      }
      .ag-pt-tier-badge::after,
      .ag-plan-tier-badge::after {
        content: "";
        position: absolute;
        top: -40%;
        left: -65%;
        width: 48%;
        height: 180%;
        background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.85), transparent);
        transform: skewX(-24deg);
        opacity: 0;
        pointer-events: none;
      }
      .ag-pt-tier-badge.is-glint::after,
      .ag-pt-tier-badge:hover::after,
      .ag-plan-tier-badge.is-glint::after,
      .ag-plan-tier-badge:hover::after {
        animation: ag-pt-metal-glint 740ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
      }
      @keyframes ag-pt-metal-glint {
        0% { left: -65%; opacity: 0; }
        24% { opacity: 0.96; }
        100% { left: 138%; opacity: 0; }
      }

      .ag-pt-badge-free { background: linear-gradient(135deg, #3b404c, #525866); color: #f4f4f7; }
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-pt-badge-free,
      :host([data-panel-tone="light"]) .ag-pt-badge-free { background: linear-gradient(135deg, #e2e6ef, #cbd2e0); color: #333b4a; }
      .ag-pt-badge-pro { background: linear-gradient(135deg, #3b82f6 0%, #6366f1 42%, #a78bfa 80%, #c4b5fd 100%); color: #ffffff; }
      .ag-pt-badge-ultra5 {
        background: linear-gradient(125deg, #fffdf7 0%, #f3ede2 26%, #ddd2be 50%, #b6a892 76%, #7c705f 100%);
        color: #1c1812;
        border: 1px solid rgba(255, 252, 244, 0.28);
        box-shadow: inset 0 1px 0 rgba(255, 252, 244, 0.68), inset 0 -1px 0 rgba(124, 112, 95, 0.32);
      }
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-pt-badge-ultra5,
      :host([data-panel-tone="light"]) .ag-pt-badge-ultra5 {
        background: linear-gradient(125deg, #ede4d3 0%, #fffdf7 34%, #cfc2ab 68%, #f3ede2 100%);
        color: #2e271e;
        border: 1px solid rgba(154, 138, 112, 0.46);
      }
      .ag-pt-badge-ultra20 {
        background: linear-gradient(125deg, #f9a8d4 0%, #fde68a 30%, #c4b5fd 68%, #99f6e4 100%);
        color: #1b131a;
      }
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-pt-badge-ultra20,
      :host([data-panel-tone="light"]) .ag-pt-badge-ultra20 {
        background: linear-gradient(125deg, #be3e6c 0%, #c67b2e 34%, #7c3aed 68%, #0f8678 100%);
        color: #ffffff;
      }

      /* Detail card top line & avatar ring */
      #plan-detail-card { position: relative; overflow: visible; }
      .ag-plan-topline {
        height: 2px;
        width: 100%;
        border-radius: 6px 6px 0 0;
        background: var(--t-grad, linear-gradient(135deg, #3b82f6, #6366f1, #a78bfa));
        margin-bottom: 8px;
        opacity: 0.92;
        transition: opacity 220ms ease;
      }
      #plan-detail-card[data-tier="free"] .ag-plan-topline { opacity: 0.26; }
      .ag-plan-account-chip { display: inline-flex; align-items: center; gap: 7px; }
      .ag-plan-avatar-ring {
        position: relative; overflow: visible;
        width: 22px; height: 22px; border-radius: 50%; padding: 0;
        background: transparent;
        box-shadow: none;
        display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
      }
      .ag-plan-avatar-ring .ag-active-avatar-hat {
        position: absolute;
        width: 148.5714%; height: 148.5714%;
        left: -24.2857%; top: -24.2857%;
        pointer-events: none; user-select: none; z-index: 3; display: block;
        filter: drop-shadow(0 0.7px 1px rgba(0, 0, 0, 0.26));
      }
      .ag-plan-avatar-ring .ag-active-avatar-hat[hidden] { display: none !important; }
      .ag-plan-avatar-ring .ag-active-avatar-hat-svg { width: 100%; height: 100%; display: block; overflow: visible; }
      .ag-plan-avatar-ring.is-paid-ring {
        padding: 1.75px;
        background: conic-gradient(
          from 0deg,
          #6995ff 0deg,
          #a4a6ff 16deg,
          #a9a8ff 34deg,
          #a9a8ff 48deg,
          #9aa4ff 62deg,
          #5f92ff 76deg,
          #3186ff 90deg,
          #3186ff 344deg,
          #6995ff 360deg
        );
        box-shadow: none;
      }
      .ag-plan-avatar-core {
        width: 100%; height: 100%; border-radius: 50%;
        background: var(--ag-pt-bg-elev, #1e1e20); color: var(--ag-pt-text-1, #f4f4f4);
        display: flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 500;
      }
      .ag-plan-avatar-ring.is-paid-ring .ag-plan-avatar-core {
        box-shadow: 0 0 0 1px var(--ag-pt-bg-elev, #1e1e20);
      }

      /* Cross-region and independent currency pills */
      .ag-plan-meta-pill {
        display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 999px;
        font-size: 10px; font-weight: 400; white-space: nowrap; flex-shrink: 0;
        background: rgba(148, 163, 184, 0.12);
        border: 1px solid rgba(148, 163, 184, 0.30);
        color: var(--ag-text-secondary, #b8b8bc);
      }
      .ag-plan-meta-pill.is-hidden { display: none !important; }

      /* Inline SVG flag slot */
      .ag-plan-flag-slot { display: inline-flex; align-items: center; margin-right: 6px; flex-shrink: 0; }
      .ag-plan-wheel-enhanced > .ag-dropdown-menu { display: none !important; }

      /* Inline actual paid editor */
      #p-det-price.is-editable {
        cursor: pointer;
        padding: 1px 6px;
        border-radius: 5px;
        border: 1px dashed var(--t-bd, rgba(167, 139, 250, 0.5));
        transition: background 140ms ease;
      }
      #p-det-price.is-editable:hover { background: var(--t-soft, rgba(96, 165, 250, 0.12)); }
      .ag-plan-price-inline-input {
        width: 104px; height: 24px; padding: 0 7px; border-radius: 5px;
        border: 1px solid var(--ag-pt-border-strong, var(--ag-border-subcard, rgba(255, 255, 255, 0.18)));
        background: var(--ag-bg-input, #222224);
        color: var(--ag-text-primary, #f4f4f4);
        font-size: 11.5px; font-variant-numeric: tabular-nums; outline: none;
      }
      .ag-plan-price-inline-input:focus,
      .ag-plan-price-inline-input:focus-visible {
        outline: none;
        box-shadow: none;
      }

      /* Bottom quota multiplier bar */
      #plan-multiplier-bar {
        margin-top: 8px; padding: 7px 12px; border-radius: 8px;
        background: var(--ag-bg-subcard, var(--ag-pt-bg-elev));
        border: 1px solid var(--t-banner-bd, var(--ag-border-subcard));
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
      }
      .ag-plan-mult-label { font-size: 11px; color: var(--ag-text-muted, #85858a); font-weight: 400; }
      .ag-plan-mult-right { display: inline-flex; align-items: center; gap: 8px; }
      .ag-plan-mult-val {
        font-size: 14px; font-weight: 500; font-variant-numeric: tabular-nums;
        background: var(--t-grad, linear-gradient(135deg, #3b82f6, #a78bfa));
        -webkit-background-clip: text; background-clip: text; color: transparent;
        transition: transform 220ms cubic-bezier(0.22, 1.35, 0.36, 1);
      }
      .ag-plan-mult-val.is-bump { transform: scale(1.24); }

      /* Price capsule 60fps transitions */
      #plan-summary-price-badge[data-tier] {
        position: relative;
        border: 1.5px solid transparent;
        background: linear-gradient(var(--t-cap-bg), var(--t-cap-bg)) padding-box, var(--t-bd-grad) border-box;
        color: var(--t-text);
        font-variant-numeric: tabular-nums;
        box-shadow: var(--t-inset), 0 0 14px var(--t-glow);
        transition: width 360ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 260ms ease, transform 240ms cubic-bezier(0.22, 1.25, 0.36, 1);
        overflow: visible;
      }
      #plan-summary-price-badge::after {
        content: "";
        position: absolute;
        inset: -1.5px;
        border-radius: 999px;
        padding: 1.5px;
        background: linear-gradient(105deg, transparent 20%, var(--t-sheen, rgba(255,255,255,0.85)) 50%, transparent 80%);
        background-size: 220% 100%;
        background-position: 160% 0;
        opacity: 0;
        pointer-events: none;
        -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
        -webkit-mask-composite: xor;
        mask-composite: exclude;
      }
      #plan-summary-price-badge.is-sweeping::after {
        animation: ag-pt-cap-sweep var(--price-ms, 460ms) cubic-bezier(0.22, 1, 0.36, 1) forwards;
      }
      @keyframes ag-pt-cap-sweep {
        0% { opacity: 0; background-position: 160% 0; }
        25% { opacity: 0.98; }
        100% { opacity: 0; background-position: -60% 0; }
      }
      #plan-summary-price-badge.is-drop {
        box-shadow: var(--t-inset), 0 0 0 3px rgba(52, 211, 153, 0.24), 0 4px 16px rgba(16, 185, 129, 0.25);
        animation: ag-pt-cap-pop 340ms cubic-bezier(0.22, 1.25, 0.36, 1);
      }
      #plan-summary-price-badge.is-rise {
        box-shadow: var(--t-inset), 0 0 0 3px rgba(244, 114, 182, 0.24), 0 4px 16px rgba(244, 114, 182, 0.24);
        animation: ag-pt-cap-pop 340ms cubic-bezier(0.22, 1.25, 0.36, 1);
      }
      #plan-summary-price-badge.is-neutral {
        box-shadow: var(--t-inset), 0 0 0 3px var(--t-glow);
        animation: ag-pt-cap-pop 340ms cubic-bezier(0.22, 1.25, 0.36, 1);
      }
      @keyframes ag-pt-cap-pop {
        0% { transform: scale(1); }
        45% { transform: scale(1.04); }
        100% { transform: scale(1); }
      }

      .ag-pt-price-delta {
        position: absolute;
        right: 6px;
        top: -20px;
        padding: 1px 6px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
        pointer-events: none;
        opacity: 0;
        white-space: nowrap;
        z-index: 12;
      }
      .ag-pt-price-delta.is-drop { color: #10b981; background: rgba(16, 185, 129, 0.16); border: 1px solid rgba(52, 211, 153, 0.45); }
      .ag-pt-price-delta.is-rise { color: #f43f5e; background: rgba(244, 63, 94, 0.14); border: 1px solid rgba(251, 113, 133, 0.45); }
      .ag-pt-price-delta.is-active { animation: ag-pt-delta-float 1500ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }
      @keyframes ag-pt-delta-float {
        0% { opacity: 0; transform: translateY(6px) scale(0.9); }
        18% { opacity: 1; transform: translateY(0) scale(1); }
        78% { opacity: 1; transform: translateY(-2px) scale(1); }
        100% { opacity: 0; transform: translateY(-9px) scale(0.95); }
      }

      .ag-pt-slot-wrap { display: inline-flex; align-items: center; height: 1.35em; line-height: 1.35em; overflow: hidden; }
      .ag-pt-slot-col { display: inline-block; height: 1.35em; line-height: 1.35em; overflow: hidden; vertical-align: top; }
      .ag-pt-slot-reel { display: flex; flex-direction: column; will-change: transform; }
      .ag-pt-slot-reel span { display: block; height: 1.35em; line-height: 1.35em; text-align: center; }
      .ag-pt-sym-up { display: inline-block; animation: ag-pt-sym-up calc(var(--price-ms, 460ms) * 0.75) cubic-bezier(0.22, 1, 0.36, 1) both; }
      .ag-pt-sym-down { display: inline-block; animation: ag-pt-sym-down calc(var(--price-ms, 460ms) * 0.75) cubic-bezier(0.22, 1, 0.36, 1) both; }
      @keyframes ag-pt-sym-up { 0% { opacity: 0; filter: blur(3px); transform: translateY(6px); } 100% { opacity: 1; filter: blur(0); transform: translateY(0); } }
      @keyframes ag-pt-sym-down { 0% { opacity: 0; filter: blur(3px); transform: translateY(-6px); } 100% { opacity: 1; filter: blur(0); transform: translateY(0); } }

      .ag-pt-focus-stage { position: relative; display: inline-flex; align-items: center; height: 1.35em; }
      .ag-pt-focus-out { position: absolute; left: 0; top: 0; white-space: nowrap; pointer-events: none; animation: ag-pt-f-out calc(var(--price-ms, 460ms) * 0.6) ease-in forwards; }
      .ag-pt-focus-in { display: inline-block; white-space: nowrap; animation: ag-pt-f-in var(--price-ms, 460ms) cubic-bezier(0.22, 1, 0.36, 1) both; }
      @keyframes ag-pt-f-out { 0% { opacity: 1; filter: blur(0); transform: scale(1); } 100% { opacity: 0; filter: blur(6px); transform: scale(0.94); } }
      @keyframes ag-pt-f-in { 0% { opacity: 0; filter: blur(6px); transform: scale(1.04); } 100% { opacity: 1; filter: blur(0); transform: scale(1); } }

      /* 3D depth-blur wheel popover */
      .ag-plan-wheel-floating {
        position: fixed;
        z-index: 2147483000;
        -webkit-app-region: no-drag;
        app-region: no-drag;
        font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      }
      .ag-pw-card {
        width: 376px;
        max-width: calc(100vw - 24px);
        background: var(--ag-pt-wheel-bg);
        border: 1px solid var(--ag-pt-border-strong);
        border-radius: 18px;
        box-shadow: var(--ag-pt-shadow-pop);
        overflow: hidden;
        display: flex;
        flex-direction: column;
        user-select: none;
        color: var(--ag-pt-text-1);
        will-change: transform, opacity;
        animation: ag-pw-enter 180ms cubic-bezier(0.23, 1, 0.32, 1) both;
      }
      @keyframes ag-pw-enter {
        0% { opacity: 0; transform: translate3d(0, 6px, 0) scale(0.98); }
        100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
      }
      .ag-pw-top { padding: 11px 13px 9px; border-bottom: 1px solid var(--ag-pt-border); display: flex; flex-direction: column; gap: 8px; }
      .ag-pw-head-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .ag-pw-title { font-size: 13px; font-weight: 450; color: var(--ag-pt-text-1); }
      .ag-pw-count { font-size: 11px; color: var(--ag-pt-text-3); font-variant-numeric: tabular-nums; }
      .ag-pw-close-btn {
        width: 24px; height: 24px; border-radius: 50%; border: 1px solid var(--ag-pt-border);
        background: var(--ag-pt-bg-input); color: var(--ag-pt-text-2);
        display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
        transition: color 140ms ease, border-color 140ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      .ag-pw-close-btn:hover { color: var(--ag-pt-text-1); border-color: var(--ag-pt-border-strong); }
      .ag-pw-close-btn:active { transform: scale(0.93); }
      .ag-pw-close-btn:focus-visible,
      .ag-pw-chip:focus-visible,
      .ag-pw-cancel-btn:focus-visible,
      .ag-pw-confirm-btn:focus-visible,
      #p-det-price.is-editable:focus-visible {
        outline: 2px solid var(--t-accent, #60a5fa);
        outline-offset: 2px;
      }
      .ag-pw-search-wrap { position: relative; display: flex; align-items: center; }
      .ag-pw-search-icon { position: absolute; left: 9px; width: 13px; height: 13px; color: var(--ag-pt-text-3); pointer-events: none; }
      .ag-pw-search {
        width: 100%; height: 32px; padding: 0 10px 0 30px; border-radius: 9px;
        border: 1px solid var(--ag-pt-border-strong); background: var(--ag-pt-bg-input);
        color: var(--ag-pt-text-1); font-size: 12px; outline: none; box-sizing: border-box;
        transition: border-color 140ms ease;
      }
      .ag-pw-search:focus {
        outline: none;
        box-shadow: none;
        border-color: var(--ag-pt-border-strong);
      }
      .ag-pw-search:focus-visible {
        outline: none;
        box-shadow: none;
        border-color: var(--t-bd, var(--ag-pt-border-strong));
      }
      .ag-pw-chips { display: flex; align-items: center; gap: 5px; overflow-x: auto; overflow-y: hidden; padding-bottom: 5px; box-sizing: border-box; }
      .ag-pw-chips[data-native-scrollbar="true"]::-webkit-scrollbar { display: block !important; width: 4px !important; height: 4px !important; }
      .ag-pw-chips[data-native-scrollbar="true"]::-webkit-scrollbar-button { display: none !important; width: 0 !important; height: 0 !important; }
      .ag-pw-chips[data-native-scrollbar="true"]::-webkit-scrollbar-track,
      .ag-pw-chips[data-native-scrollbar="true"]::-webkit-scrollbar-corner { background: transparent !important; }
      .ag-pw-chips[data-native-scrollbar="true"]::-webkit-scrollbar-thumb { background: var(--ag-scrollbar-thumb, rgba(255, 255, 255, 0.30)) !important; border-radius: 999px !important; }
      .ag-pw-chips[data-native-scrollbar="true"]::-webkit-scrollbar-thumb:hover { background: var(--ag-scrollbar-hover, rgba(255, 255, 255, 0.50)) !important; }
      .ag-pw-overlay[data-theme="light"] .ag-pw-chips[data-native-scrollbar="true"]::-webkit-scrollbar-thumb { background: rgba(15, 23, 42, 0.28) !important; }
      .ag-pw-overlay[data-theme="light"] .ag-pw-chips[data-native-scrollbar="true"]::-webkit-scrollbar-thumb:hover { background: rgba(15, 23, 42, 0.48) !important; }
      .ag-pw-chip {
        flex-shrink: 0; border: 1px solid var(--ag-pt-border); background: var(--ag-pt-bg-input);
        color: var(--ag-pt-text-2); font-size: 11px; padding: 3px 8px; border-radius: 999px; cursor: pointer;
        transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      .ag-pw-chip:active { transform: scale(0.96); }
      .ag-pw-chip.is-active { background: var(--t-soft, rgba(96, 165, 250, 0.15)); border-color: var(--t-bd, rgba(167, 139, 250, 0.56)); color: var(--t-text, #c4b5fd); font-weight: 450; }

      .ag-pw-viewport { position: relative; height: 296px; overflow: hidden; cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; outline: none; perspective: 720px; }
      .ag-pw-viewport:focus-visible { box-shadow: inset 0 0 0 2px var(--t-accent, #60a5fa); }
      .ag-pw-viewport:active,
      .ag-pw-viewport.is-dragging,
      .ag-pw-viewport.is-dragging * { cursor: grabbing !important; }
      .ag-pw-viewport::before, .ag-pw-viewport::after { content: ""; position: absolute; left: 0; right: 0; height: 70px; pointer-events: none; z-index: 5; }
      .ag-pw-viewport::before { top: 0; background: linear-gradient(to bottom, var(--ag-pt-wheel-fade) 12%, transparent 100%); }
      .ag-pw-viewport::after { bottom: 0; background: linear-gradient(to top, var(--ag-pt-wheel-fade) 18%, transparent 100%); }

      .ag-pw-arrow-wrap { position: absolute; left: 16px; top: 50%; transform: translateY(-50%); z-index: 8; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; pointer-events: none; }
      .ag-pw-arrow-svg { width: 20px; height: 20px; color: var(--t-accent, #60a5fa); will-change: transform; }
      .ag-pw-items-layer { position: absolute; inset: 0; z-index: 2; }
      .ag-pw-item {
        position: absolute; left: 52px; right: 16px; top: 50%;
        display: flex; align-items: center; gap: 10px;
        transform-origin: left center; will-change: transform, opacity, filter;
        cursor: pointer; white-space: nowrap; overflow: hidden;
      }
      .ag-pw-item-main { font-size: 18px; font-weight: 500; letter-spacing: -0.02em; color: var(--ag-pt-text-1); }
      .ag-pw-item-sub { font-size: 12px; font-weight: 400; color: var(--ag-pt-text-3); margin-left: 6px; }
      .ag-pw-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: var(--ag-pt-text-3); font-size: 12.5px; }
      .ag-pw-empty[hidden] { display: none !important; }

      .ag-pw-float-pill {
        position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%); z-index: 9;
        min-width: min(248px, calc(100% - 24px)); max-width: calc(100% - 24px); padding: 7px 13px; border-radius: 999px;
        background: var(--ag-pt-wheel-pill); border: 1px solid var(--ag-pt-border-strong);
        box-shadow: 0 10px 24px rgba(0, 0, 0, 0.34);
        display: flex; align-items: center; justify-content: space-between; gap: 10px; pointer-events: none;
        transition: opacity 150ms ease, filter 150ms ease, transform 150ms ease;
      }
      .ag-pw-float-pill.is-scrolling { opacity: 0.36; filter: blur(2.4px); transform: translateX(-50%) scale(0.96); }
      .ag-pw-pill-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
      .ag-pw-pill-meta { display: flex; flex-direction: column; line-height: 1.22; min-width: 0; }
      .ag-pw-pill-name { font-size: 12px; font-weight: 450; color: var(--ag-pt-text-1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .ag-pw-pill-sub { font-size: 10px; color: var(--ag-pt-text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .ag-pw-pill-right { display: flex; flex-direction: column; align-items: flex-end; line-height: 1.18; flex-shrink: 0; }
      .ag-pw-pill-sym { font-size: 12px; font-weight: 500; color: var(--ag-pt-text-1); font-variant-numeric: tabular-nums; }
      .ag-pw-pill-price { font-size: 10px; color: var(--t-text, #c4b5fd); font-variant-numeric: tabular-nums; font-weight: 450; }

      .ag-pw-touch-dot {
        position: absolute; left: 0; top: 0; width: 42px; height: 42px; border-radius: 50%;
        background: rgba(148, 163, 184, 0.16); border: 1px solid var(--ag-pt-border-strong);
        transform: translate3d(-999px, -999px, 0) translate(-50%, -50%) scale(0.6); opacity: 0; pointer-events: none; z-index: 12;
        will-change: transform, opacity;
        transition: opacity 140ms ease;
      }
      .ag-pw-touch-dot.is-visible { opacity: 1; }

      .ag-pw-footer {
        padding: 9px 13px; border-top: 1px solid var(--ag-pt-border);
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        background: var(--ag-pt-bg-elev);
      }
      .ag-pw-foot-hint { font-size: 11px; color: var(--ag-pt-text-3); }
      .ag-pw-foot-actions { display: inline-flex; align-items: center; gap: 7px; }
      .ag-pw-cancel-btn {
        border: 1px solid var(--ag-pt-border-strong); background: transparent;
        color: var(--ag-pt-text-2); font-size: 11.5px; padding: 4px 11px; border-radius: 999px; cursor: pointer;
        transition: color 140ms ease, border-color 140ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      .ag-pw-cancel-btn:hover { color: var(--ag-pt-text-1); }
      .ag-pw-cancel-btn:active { transform: scale(0.96); }
      .ag-pw-confirm-btn {
        border: none; background: var(--t-badge-bg); color: var(--t-badge-fg);
        font-size: 11.5px; font-weight: 500; padding: 5px 13px; border-radius: 999px; cursor: pointer;
        box-shadow: var(--t-inset), 0 2px 10px var(--t-glow); white-space: nowrap;
        transition: filter 140ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      .ag-pw-confirm-btn:hover { filter: brightness(1.06); }
      .ag-pw-confirm-btn:active { transform: scale(0.96); }

      /* Standalone 3D depth-blur language wheel popover (Settings page & shared triggers) */
      .ag-pw-backdrop {
        position: fixed;
        inset: 0;
        z-index: 2147482999;
        background: rgba(8, 10, 16, 0.34);
        backdrop-filter: blur(2px);
        -webkit-backdrop-filter: blur(2px);
        pointer-events: auto;
        animation: ag-pw-backdrop-enter 150ms ease-out both;
      }
      .ag-pw-backdrop[data-theme="light"] {
        background: rgba(15, 23, 42, 0.18);
      }
      @keyframes ag-pw-backdrop-enter {
        0% { opacity: 0; }
        100% { opacity: 1; }
      }
      .ag-plan-wheel-floating[data-plan-wheel-overlay="language"] {
        --ag-flag-rim: rgba(255, 255, 255, 0.22);
        --ag-pt-wheel-bg: #16181e;
        --ag-pt-wheel-fade: #16181e;
        --ag-pt-wheel-pill: #1e212b;
        --ag-pt-bg-elev: rgba(255, 255, 255, 0.03);
        --ag-pt-bg-input: rgba(255, 255, 255, 0.06);
        --ag-pt-border: rgba(255, 255, 255, 0.10);
        --ag-pt-border-strong: rgba(255, 255, 255, 0.16);
        --ag-pt-text-1: #f4f4f6;
        --ag-pt-text-2: #b4b6be;
        --ag-pt-text-3: #8a8f9e;
        --ag-pt-shadow-pop: 0 24px 56px rgba(0, 0, 0, 0.62), 0 6px 18px rgba(0, 0, 0, 0.36);
        --ag-lw-center-y: 43%;
        --t-accent: var(--ag-host-accent, #60a5fa);
        --t-soft: color-mix(in srgb, var(--t-accent) 16%, transparent);
        --t-bd: color-mix(in srgb, var(--t-accent) 46%, transparent);
        --t-text: var(--ag-host-accent-text, #93c5fd);
        --t-badge-bg: var(--t-accent);
        --t-badge-fg: var(--ag-host-accent-fg, #ffffff);
        --t-inset: inset 0 1px 0 rgba(255, 255, 255, 0.22);
        --t-glow: color-mix(in srgb, var(--t-accent) 28%, transparent);
      }
      .ag-plan-wheel-floating[data-plan-wheel-overlay="language"][data-theme="light"] {
        --ag-flag-rim: rgba(15, 23, 42, 0.22);
        --ag-pt-wheel-bg: #ffffff;
        --ag-pt-wheel-fade: #ffffff;
        --ag-pt-wheel-pill: #f8fafc;
        --ag-pt-bg-elev: rgba(15, 23, 42, 0.03);
        --ag-pt-bg-input: rgba(15, 23, 42, 0.05);
        --ag-pt-border: rgba(15, 23, 42, 0.11);
        --ag-pt-border-strong: rgba(15, 23, 42, 0.17);
        --ag-pt-text-1: #0f172a;
        --ag-pt-text-2: #475569;
        --ag-pt-text-3: #64748b;
        --ag-pt-shadow-pop: 0 22px 48px rgba(15, 23, 42, 0.20), 0 4px 14px rgba(15, 23, 42, 0.10);
        --t-text: var(--ag-host-accent-text, #2563eb);
      }
      .ag-plan-wheel-floating[data-plan-wheel-overlay="language"] .ag-pw-card {
        width: 392px;
        max-width: calc(100vw - 32px);
      }
      .ag-plan-wheel-floating[data-plan-wheel-overlay="language"] .ag-pw-viewport {
        height: 256px;
      }
      .ag-plan-wheel-floating[data-plan-wheel-overlay="language"] .ag-pw-viewport::before {
        height: 44px;
        background: linear-gradient(to bottom, var(--ag-pt-wheel-fade) 4%, transparent 100%);
      }
      .ag-plan-wheel-floating[data-plan-wheel-overlay="language"] .ag-pw-viewport::after {
        height: 58px;
        background: linear-gradient(to top, var(--ag-pt-wheel-fade) 16%, transparent 100%);
      }
      .ag-plan-wheel-floating[data-plan-wheel-overlay="language"] .ag-pw-arrow-wrap,
      .ag-plan-wheel-floating[data-plan-wheel-overlay="language"] .ag-pw-item {
        top: var(--ag-lw-center-y, 43%);
      }
      .ag-plan-wheel-floating[data-plan-wheel-overlay="language"] .ag-pw-close-btn {
        width: 32px; height: 32px; min-width: 32px; min-height: 32px; border-radius: 9px;
      }
      .ag-plan-wheel-floating[data-plan-wheel-overlay="language"] .ag-pw-float-pill {
        bottom: 10px;
        padding: 6px 13px;
        pointer-events: auto;
        cursor: pointer;
        border-radius: 999px;
        text-align: left;
      }
      .ag-plan-wheel-floating[data-plan-wheel-overlay="language"] .ag-pw-float-pill[hidden] {
        display: none !important;
      }
      .ag-plan-wheel-floating[data-plan-wheel-overlay="language"] .ag-pw-float-pill:hover {
        border-color: var(--t-bd, var(--ag-pt-border-strong));
      }
      .ag-lw-item-text {
        display: inline-flex;
        align-items: baseline;
        gap: 7px;
        min-width: 0;
        overflow: hidden;
      }
      .ag-lw-native {
        font-size: 16.5px;
        font-weight: 500;
        letter-spacing: -0.015em;
        color: var(--ag-pt-text-1);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-lw-sub {
        font-size: 11.5px;
        font-weight: 400;
        color: var(--ag-pt-text-3);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-lw-iso-badge {
        font-size: 10.5px;
        font-weight: 500;
        letter-spacing: 0.03em;
        padding: 2px 7px;
        border-radius: 999px;
        background: var(--t-soft, rgba(96, 165, 250, 0.15));
        border: 1px solid var(--t-bd, rgba(96, 165, 250, 0.36));
        color: var(--t-text, #93c5fd);
        font-variant-numeric: tabular-nums;
      }
      .ag-pw-card[dir="rtl"] .ag-pw-arrow-wrap {
        left: auto;
        right: 16px;
      }
      .ag-pw-card[dir="rtl"] .ag-pw-arrow-svg {
        transform: scaleX(-1);
      }
      .ag-pw-card[dir="rtl"] .ag-pw-item {
        left: 16px;
        right: 52px;
        transform-origin: right center;
      }

      /* Custom plan tier dropdown options */
      .ag-plan-tier-opt {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%;
      }
      .ag-plan-tier-opt-left { display: inline-flex; align-items: center; gap: 7px; min-width: 0; }
      .ag-plan-tier-opt-info { display: flex; flex-direction: column; line-height: 1.25; min-width: 0; }
      .ag-plan-tier-opt-name { font-size: 12px; font-weight: 450; color: var(--ag-text-primary); }
      .ag-plan-tier-opt-sub { font-size: 10px; color: var(--ag-text-muted); }
      .ag-plan-tier-opt-price { font-size: 11px; font-weight: 500; font-variant-numeric: tabular-nums; color: var(--ag-text-primary); white-space: nowrap; }

      /* Material and price motion preferences */
      .ag-plan-prefs-box {
        margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--ag-border-subcard);
        display: flex; flex-direction: column; gap: 7px;
      }
      .ag-plan-prefs-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
      .ag-plan-prefs-lbl { font-size: 10px; color: var(--ag-text-muted); }
      .ag-plan-prefs-seg { display: inline-flex; align-items: center; gap: 3px; flex-wrap: wrap; }

      @media (prefers-reduced-motion: reduce) {
        .ag-pt-tier-badge.is-glint::after,
        .ag-pt-tier-badge:hover::after,
        #plan-summary-price-badge,
        #plan-summary-price-badge.is-sweeping::after,
        #plan-summary-price-badge.is-drop,
        #plan-summary-price-badge.is-rise,
        #plan-summary-price-badge.is-neutral,
        .ag-pt-price-delta.is-active,
        .ag-pt-sym-up,
        .ag-pt-sym-down,
        .ag-pt-focus-out,
        .ag-pt-focus-in,
        .ag-pw-backdrop,
        .ag-pw-card,
        .ag-pw-float-pill,
        .ag-pw-touch-dot,
        .ag-pw-close-btn,
        .ag-pw-chip,
        .ag-pw-cancel-btn,
        .ag-pw-confirm-btn {
          animation: none !important;
          transition: none !important;
        }
        .ag-pw-close-btn:active,
        .ag-pw-chip:active,
        .ag-pw-cancel-btn:active,
        .ag-pw-confirm-btn:active {
          transform: none !important;
        }
      }
    `;
  }

  function ensurePlanRedesignStyles(rootNode, doc) {
    if (!rootNode || !doc || typeof doc.createElement !== 'function') return null;
    try {
      const existing = rootNode.querySelector ? rootNode.querySelector(`#${PLAN_REDESIGN_STYLE_ID}`) : null;
      if (existing) return existing;
      const st = doc.createElement('style');
      st.id = PLAN_REDESIGN_STYLE_ID;
      st.textContent = buildPlanRedesignCss();
      if (typeof rootNode.appendChild === 'function') {
        rootNode.appendChild(st);
      }
      return st;
    } catch {
      return null;
    }
  }

  let wheelDialogIdSeq = 0;

  function getFocusableWheelDialogControls(cardEl) {
    if (!cardEl || typeof cardEl.querySelectorAll !== 'function') return [];
    const nodes = Array.from(cardEl.querySelectorAll('button, input, select, textarea, a[href], [tabindex]') || []);
    return nodes.filter((el) => {
      if (!el || el.hidden || el.disabled) return false;
      if (el.getAttribute?.('aria-hidden') === 'true') return false;
      if (el.style?.display === 'none' || el.style?.visibility === 'hidden') return false;
      const tabAttr = el.getAttribute?.('tabindex');
      if (tabAttr !== null && tabAttr !== undefined && Number(tabAttr) < 0) return false;
      if (typeof el.tabIndex === 'number' && el.tabIndex < 0) return false;
      return true;
    });
  }

  function trapWheelDialogTabFocus(cardEl, e, doc) {
    if (!e || e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return false;
    const list = getFocusableWheelDialogControls(cardEl);
    if (!list.length) return false;
    const root = typeof cardEl?.getRootNode === 'function' ? cardEl.getRootNode() : null;
    const active = (root && root.activeElement) || doc?.activeElement || null;
    const idx = list.indexOf(active);
    e.preventDefault?.();
    e.stopPropagation?.();
    const nextIdx = e.shiftKey
      ? (idx <= 0 ? list.length - 1 : idx - 1)
      : ((idx < 0 || idx >= list.length - 1) ? 0 : idx + 1);
    const nextEl = list[nextIdx];
    if (nextEl && typeof nextEl.focus === 'function') {
      try { nextEl.focus({ preventScroll: true }); } catch { try { nextEl.focus(); } catch { } }
    }
    return true;
  }

  function createImeCompositionGuard(graceMs = 50) {
    let composing = false;
    let lastCompositionEndAt = 0;
    let postCompositionPending = false;
    let suppressedEvent = null;

    function onCompositionStart() {
      composing = true;
      postCompositionPending = false;
      suppressedEvent = null;
    }

    function onCompositionEnd() {
      composing = false;
      lastCompositionEndAt = Date.now();
      postCompositionPending = true;
    }

    function reset() {
      composing = false;
      lastCompositionEndAt = 0;
      postCompositionPending = false;
      suppressedEvent = null;
    }

    function isPostCompositionKeySuppressed(e) {
      if (!e) return false;
      if (e === suppressedEvent) return true;
      if (composing) return true;
      if (!postCompositionPending) return false;
      if ((Date.now() - lastCompositionEndAt) > graceMs) {
        postCompositionPending = false;
        return false;
      }
      if (e.key === 'Enter' || e.key === 'Escape') {
        postCompositionPending = false;
        suppressedEvent = e;
        return true;
      }
      postCompositionPending = false;
      return false;
    }

    function bindInput(inputEl) {
      if (!inputEl || typeof inputEl.addEventListener !== 'function') return () => { };
      inputEl.addEventListener('compositionstart', onCompositionStart);
      inputEl.addEventListener('compositionend', onCompositionEnd);
      return () => {
        try { inputEl.removeEventListener?.('compositionstart', onCompositionStart); } catch { }
        try { inputEl.removeEventListener?.('compositionend', onCompositionEnd); } catch { }
      };
    }

    return {
      reset,
      isPostCompositionKeySuppressed,
      bindInput
    };
  }

  class PlanBlurWheel {
    constructor(mount, opts) {
      this.mount = mount;
      this.doc = opts.doc || (typeof document !== 'undefined' ? document : null);
      this.win = opts.win || (typeof window !== 'undefined' ? window : null);
      this.target = opts.target || 'country';
      this.lang = opts.lang || 'zh-CN';
      this.copy = getPlanRedesignCopy(this.lang);
      this.title = opts.title || this.getDefaultTitle();
      this.prefs = normalizePlanUiPrefs(opts.prefs);
      this.core = opts.core || null;
      this.getPlanContext = opts.getPlanContext || (() => ({ specKey: 'pro', billingCountry: 'US', billingCurrency: 'USD' }));
      this.onConfirm = opts.onConfirm || (() => { });
      this.onClose = opts.onClose || (() => { });
      this.onDragCancel = typeof opts.onDragCancel === 'function' ? opts.onDragCancel : null;
      this._idPrefix = `ag-pw-${++wheelDialogIdSeq}`;

      this.group = 'all';
      this.query = '';
      this.items = [];
      this.nodes = [];
      this.pos = 0;
      this.vel = 0;
      this.targetPos = null;
      this.dragging = false;
      this.dragMoved = false;
      this.activePointerId = null;
      this._hasPointerCapture = false;
      this._downItemIdx = null;
      this._confirmedInPointerSeq = false;
      this.lastMoveTime = 0;
      this.velSamples = [];
      this.suppressItemClickUntil = 0;
      this._lastHandledMoveEvent = null;
      this._lastHandledEndEvent = null;
      this._winMoveHandler = null;
      this._winUpHandler = null;
      this._winBlurHandler = null;
      this.arrowAngle = 0;
      this.lastIdx = -1;
      this.destroyed = false;
      this.raf = 0;
      this._renderRaf = 0;
      this._vpRect = null;
      this._nodeStates = [];
      this._perf = { rectReads: 0, frameRenders: 0, tickCount: 0 };
      this._imeGuard = createImeCompositionGuard();
      this._unbindImeInput = null;
      this._disposeChipsWheel = null;

      this.build();
      this.refresh(opts.initialCode || 'US');
      this.bind();
      this.renderFrame();
    }

    getDefaultTitle() {
      if (this.target === 'account') return this.copy.wheelTitleAccount;
      if (this.target === 'currency') return this.copy.wheelTitleCurrency;
      return this.copy.wheelTitleCountry;
    }

    build() {
      const c = this.copy;
      const hint = this.target === 'account' ? c.wheelHintAccount : c.wheelHintBilling;
      const chipsHtml = GROUP_ORDER.map((gk) =>
        `<button class="ag-pw-chip${gk === 'all' ? ' is-active' : ''}" data-grp="${gk}" type="button">${escapeHtmlText(c.groups[gk])}</button>`
      ).join('');

      this.mount.innerHTML = `
        <div class="ag-pw-card" role="dialog" aria-label="${escapeHtmlText(this.title)}" data-wheel-target="${escapeHtmlText(this.target)}">
          <div class="ag-pw-top">
            <div class="ag-pw-head-row">
              <div style="display:flex;align-items:baseline;gap:8px">
                <span class="ag-pw-title">${escapeHtmlText(this.title)}</span>
                <span class="ag-pw-count" data-r="cnt"></span>
              </div>
              <button class="ag-pw-close-btn" data-r="close" type="button" aria-label="${escapeHtmlText(c.wheelCloseAria)}">
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>
              </button>
            </div>
            <div class="ag-pw-search-wrap">
              <svg class="ag-pw-search-icon" viewBox="0 0 16 16" fill="none"><circle cx="7" cy="7" r="4.8" stroke="currentColor" stroke-width="1.5"/><path d="M10.8 10.8L14 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
              <input class="ag-pw-search" data-r="q" type="text" placeholder="${escapeHtmlText(c.wheelSearchPlaceholder)}" />
            </div>
            <div class="ag-pw-chips" data-native-scrollbar="true" data-r="chips">${chipsHtml}</div>
          </div>
          <div class="ag-pw-viewport" data-r="vp" tabindex="0" role="listbox" aria-label="${escapeHtmlText(this.title)}">
            <div class="ag-pw-arrow-wrap">
              <svg class="ag-pw-arrow-svg" data-r="arrow" viewBox="0 0 24 24" fill="none"><path d="M4 12h15M13 6l6 6-6 6" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </div>
            <div class="ag-pw-items-layer" data-r="layer"></div>
            <div class="ag-pw-float-pill" data-r="pill"></div>
            <div class="ag-pw-touch-dot" data-r="dot"></div>
          </div>
          <div class="ag-pw-footer">
            <span class="ag-pw-foot-hint">${escapeHtmlText(hint)}</span>
            <div class="ag-pw-foot-actions">
              <button class="ag-pw-cancel-btn" data-r="cancel" type="button">${escapeHtmlText(c.wheelCancel)}</button>
              <button class="ag-pw-confirm-btn" data-r="ok" type="button">${escapeHtmlText(c.wheelConfirm)}</button>
            </div>
          </div>
        </div>
      `;
      const q = (sel) => (typeof this.mount.querySelector === 'function' ? this.mount.querySelector(sel) : null);
      this.cardEl = q('.ag-pw-card');
      this.qEl = q('[data-r="q"]');
      this.cntEl = q('[data-r="cnt"]');
      this.chipsEl = q('[data-r="chips"]');
      this.vpEl = q('[data-r="vp"]');
      this.layerEl = q('[data-r="layer"]');
      this.arrowEl = q('[data-r="arrow"]');
      this.pillEl = q('[data-r="pill"]');
      this.dotEl = q('[data-r="dot"]');
      this.okEl = q('[data-r="ok"]');
      this.cancelEl = q('[data-r="cancel"]');
      this.closeEl = q('[data-r="close"]');
    }

    filterItems() {
      const q = this.query.trim().toLowerCase();
      let list = PLAN_REGION_CATALOG.filter((r) => {
        if (this.target === 'currency' && r.code === 'AUTO') return false;
        if (this.group === 'hot' && !r.hot) return false;
        if (this.group !== 'all' && this.group !== 'hot' && r.group !== this.group) return false;
        if (!q) return true;
        return r.zh.toLowerCase().includes(q)
          || r.tw.toLowerCase().includes(q)
          || r.en.toLowerCase().includes(q)
          || r.code.toLowerCase().includes(q)
          || r.curCode.toLowerCase().includes(q)
          || r.curZh.toLowerCase().includes(q)
          || r.curTw.toLowerCase().includes(q)
          || r.curEn.toLowerCase().includes(q)
          || r.curSym.toLowerCase().includes(q);
      });
      if (this.target === 'currency') {
        const seen = new Set();
        list = list.filter((r) => {
          if (seen.has(r.curCode)) return false;
          seen.add(r.curCode);
          return true;
        });
      }
      return list;
    }

    refresh(keepCode) {
      const list = this.filterItems();
      this.items = list;
      if (this.cntEl) this.cntEl.textContent = `${list.length} ${this.copy.wheelCountUnit}`;
      if (!this.layerEl) return;
      this.layerEl.innerHTML = '';
      this.nodes = [];
      this._nodeStates = [];
      if (!list.length) {
        this.layerEl.innerHTML = `<div class="ag-pw-empty">${escapeHtmlText(this.copy.wheelEmpty)}</div>`;
        this.vpEl?.removeAttribute?.('aria-activedescendant');
        if (this.pillEl) this.pillEl.style.opacity = '0';
        return;
      }
      if (this.pillEl) this.pillEl.style.opacity = '';
      list.forEach((item, idx) => {
        const el = this.doc.createElement('div');
        el.className = 'ag-pw-item';
        const optCode = this.target === 'currency' ? item.curCode : item.code;
        el.id = `${this._idPrefix}-opt-${idx}-${String(optCode || idx).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        el.setAttribute('role', 'option');
        el.setAttribute('data-wheel-code', optCode);
        el.setAttribute('data-wheel-index', String(idx));
        const mainText = this.target === 'currency'
          ? `${item.curCode} · ${item.curSym.trim()}`
          : (item.code === 'AUTO' ? this.copy.autoLabel : `${item.code} ${getLocalizedRegionName(item, this.lang)}`);
        const subText = this.target === 'currency'
          ? getLocalizedCurrencyName(item, this.lang)
          : (item.code === 'AUTO' ? 'AUTO' : item.en);
        el.innerHTML = `${renderRegionFlagSvg(item.code, 24)}<span><span class="ag-pw-item-main">${escapeHtmlText(mainText)}</span><span class="ag-pw-item-sub">${escapeHtmlText(subText)}</span></span>`;
        el.addEventListener('click', (e) => {
          if (this.dragMoved || Date.now() < this.suppressItemClickUntil) {
            e?.stopPropagation?.();
            return;
          }
          e?.stopPropagation?.();
          if (this._confirmedInPointerSeq) return;
          this.selectAndConfirmIndex(idx);
        });
        this.layerEl.appendChild(el);
        this.nodes.push(el);
        this._nodeStates.push({ visible: null, selected: null, transform: '', opacity: '', filter: '' });
      });

      let initIdx = (list.length > 1 && list[0]?.code === 'AUTO') ? 1 : 0;
      if (keepCode) {
        const normKeep = String(keepCode).trim().toUpperCase();
        const found = list.findIndex((x) =>
          x.code === normKeep
          || (normKeep === 'UK' && x.code === 'GB')
          || (this.target === 'currency' && x.curCode === normKeep)
        );
        if (found >= 0) initIdx = found;
      }
      this.pos = initIdx;
      this.targetPos = null;
      this.vel = 0;
      this.lastIdx = -1;
      this.updatePill(list[initIdx]);
      this.renderFrame();
    }

    getCurrentItem() {
      if (!this.items.length) return null;
      const idx = clampNum(Math.round(this.targetPos !== null ? this.targetPos : this.pos), 0, this.items.length - 1);
      return this.items[idx] || null;
    }

    updatePill(item) {
      if (!item || !this.pillEl) return;
      const c = this.copy;
      if (this.target === 'account') {
        const regName = item.code === 'AUTO' ? c.autoLabel : `${item.code} · ${getLocalizedRegionName(item, this.lang)}`;
        this.pillEl.innerHTML = `
          <div class="ag-pw-pill-left">
            ${renderRegionFlagSvg(item.code, 22)}
            <div class="ag-pw-pill-meta">
              <span class="ag-pw-pill-name">${escapeHtmlText(regName)}</span>
              <span class="ag-pw-pill-sub">${escapeHtmlText(c.wheelAccountIndependentSub)}</span>
            </div>
          </div>
          <div class="ag-pw-pill-right">
            <span class="ag-pw-pill-sym">${escapeHtmlText(item.code)}</span>
            <span class="ag-pw-pill-price">${escapeHtmlText(c.wheelAccountIndependentTag)}</span>
          </div>
        `;
        return;
      }

      const ctx = this.getPlanContext();
      const specKey = ctx.specKey || 'pro';
      const queryCountry = this.target === 'country'
        ? (item.code === 'AUTO' ? '' : item.code)
        : (ctx.billingCountry || item.code);
      const targetCur = this.target === 'currency' ? item.curCode : item.curCode;
      const calc = calcPlanPriceForCountryAndCurrency(this.core, queryCountry, targetCur, specKey);

      let pStr = '';
      let cStr = '';
      if (calc.isUnsplitUltra) {
        pStr = `$99.99–$199.99${c.perMonth}`;
        cStr = c.tierUnsetRange;
      } else if (calc.isFree) {
        pStr = `${calc.symbol}0${c.perMonth}`;
        cStr = c.freeDetailSuffix;
      } else if (calc.available && calc.amount !== null) {
        pStr = `${calc.symbol}${formatCompactMoneyNumber(calc.amount)}${c.perMonth}`;
        cStr = (calc.cnyAmount !== null && calc.currency !== 'CNY')
          ? `≈ ¥${calc.cnyAmount.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} CNY`
          : calc.currency;
      } else {
        pStr = '—';
        cStr = c.tierUnsetRange;
      }

      const titleLine = this.target === 'currency'
        ? `${getLocalizedCurrencyName(item, this.lang)} · ${item.curCode}`
        : (item.code === 'AUTO' ? c.autoLabel : `${getLocalizedCurrencyName(item, this.lang)} · ${item.curCode}`);
      const subLine = item.code === 'AUTO' ? 'AUTO' : item.en;

      this.pillEl.innerHTML = `
        <div class="ag-pw-pill-left">
          ${renderRegionFlagSvg(item.code, 22)}
          <div class="ag-pw-pill-meta">
            <span class="ag-pw-pill-name">${escapeHtmlText(titleLine)}</span>
            <span class="ag-pw-pill-sub">${escapeHtmlText(subLine)}</span>
          </div>
        </div>
        <div class="ag-pw-pill-right">
          <span class="ag-pw-pill-sym" data-r="pill-price">${escapeHtmlText(pStr)}</span>
          <span class="ag-pw-pill-price" data-r="pill-sub">${escapeHtmlText(cStr)}</span>
        </div>
      `;
    }

    refreshPillForPlanChange() {
      const cur = this.getCurrentItem();
      if (cur) this.updatePill(cur);
    }

    selectAndConfirmIndex(idx) {
      if (!this.items.length) return;
      const safeIdx = clampNum(Number(idx) || 0, 0, this.items.length - 1);
      const item = this.items[safeIdx];
      if (!item) return;
      this._confirmedInPointerSeq = true;
      this.pos = safeIdx;
      this.targetPos = null;
      this.vel = 0;
      this.lastIdx = safeIdx;
      this.updatePill(item);
      this.renderFrame();
      this.onConfirm(item);
    }

    confirm() {
      const item = this.getCurrentItem();
      if (!item) return;
      this._confirmedInPointerSeq = true;
      this.onConfirm(item);
    }

    stepBy(delta) {
      if (!this.items.length) return;
      const base = this.targetPos !== null ? this.targetPos : Math.round(this.pos);
      const next = clampNum(base + delta, 0, this.items.length - 1);
      this.targetPos = next;
      this.pos = next;
      this.vel = 0;
      this.lastIdx = next;
      this.updatePill(this.items[next]);
      this.renderFrame();
    }

    isImeKeySuppressed(e) {
      if (!e) return false;
      if (e.isComposing || e.keyCode === 229) return true;
      return Boolean(this._imeGuard?.isPostCompositionKeySuppressed(e));
    }

    handleKeydown(e) {
      if (!e) return;
      if (e.isComposing || e.keyCode === 229) return;
      if (this._imeGuard?.isPostCompositionKeySuppressed(e)) {
        e.stopPropagation?.();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault?.();
        this.stepBy(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault?.();
        this.stepBy(-1);
      } else if (e.key === 'Home') {
        e.preventDefault?.();
        if (this.items.length) this.stepBy(-this.items.length);
      } else if (e.key === 'End') {
        e.preventDefault?.();
        if (this.items.length) this.stepBy(this.items.length);
      } else if (e.key === 'Enter') {
        e.preventDefault?.();
        this.confirm();
      } else if (e.key === 'Escape') {
        e.preventDefault?.();
        e.stopPropagation?.();
        this.onClose({ reason: 'escape' });
      }
    }

    detachWindowDragListeners() {
      const targetWin = this.win || this.doc;
      if (targetWin && typeof targetWin.removeEventListener === 'function') {
        if (this._winMoveHandler) {
          try { targetWin.removeEventListener('pointermove', this._winMoveHandler); } catch { }
        }
        if (this._winUpHandler) {
          try { targetWin.removeEventListener('pointerup', this._winUpHandler); } catch { }
          try { targetWin.removeEventListener('pointercancel', this._winUpHandler); } catch { }
        }
        if (this._winBlurHandler) {
          try { targetWin.removeEventListener('blur', this._winBlurHandler); } catch { }
        }
      }
      this._winMoveHandler = null;
      this._winUpHandler = null;
      this._winBlurHandler = null;
    }

    handlePointerMove(e) {
      if (!this.dragging || !e) return;
      if (this._lastHandledMoveEvent === e) return;
      if (this.activePointerId !== null && e.pointerId !== undefined && e.pointerId !== this.activePointerId) return;
      this._lastHandledMoveEvent = e;
      if (typeof e.buttons === 'number' && e.buttons === 0) {
        this.handlePointerEnd(e, { cancelClick: true });
        return;
      }
      const cy = Number(e.clientY) || 0;
      const cx = Number(e.clientX) || 0;
      const dy = cy - this.lastY;
      if (Math.abs(cy - this.startY) > 4) {
        if (!this.dragMoved) {
          this.dragMoved = true;
          if (!this._hasPointerCapture && this.activePointerId !== null && this.vpEl && typeof this.vpEl.setPointerCapture === 'function') {
            try {
              this.vpEl.setPointerCapture(this.activePointerId);
              this._hasPointerCapture = true;
            } catch { }
          }
        }
      }
      this.lastY = cy;
      const now = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      const dt = Math.max(4, now - (this.lastMoveTime || now));
      this.lastMoveTime = now;
      const maxIdx = Math.max(0, this.items.length - 1);
      const rawStep = -dy / Math.max(24, this.prefs.rowH);
      const overEdge = (this.pos < 0 && rawStep < 0) || (this.pos > maxIdx && rawStep > 0);
      const step = overEdge ? rawStep * 0.35 : rawStep;
      this.pos += step;
      const frameVel = clampNum((step / dt) * 16.67, -2.4, 2.4);
      this.vel = frameVel * 0.85;
      this.velSamples.push({ v: frameVel, t: now });
      if (this.velSamples.length > 5) this.velSamples.shift();
      this.moveDot(cx, cy, true);
      this.requestFrameRender();
    }

    handlePointerEnd(e, endOpts = {}) {
      if (!this.dragging) return;
      if (e && this._lastHandledEndEvent === e) return;
      if (e && this.activePointerId !== null && e.pointerId !== undefined && e.pointerId !== this.activePointerId) return;
      this._lastHandledEndEvent = e || null;
      const cancelClick = Boolean(endOpts && endOpts.cancelClick);
      const pid = this.activePointerId;
      const hadCapture = this._hasPointerCapture;
      const downItemIdx = cancelClick ? null : this._downItemIdx;
      const wasDragMoved = this.dragMoved;
      this.dragging = false;
      this.dragMoved = false;
      this.activePointerId = null;
      this._hasPointerCapture = false;
      this._downItemIdx = null;
      this._vpRect = null;
      this.detachWindowDragListeners();
      if (hadCapture && pid !== null && this.vpEl && typeof this.vpEl.releasePointerCapture === 'function') {
        try { this.vpEl.releasePointerCapture(pid); } catch { }
      }
      this.vpEl?.classList?.remove?.('is-dragging');
      this.dotEl?.classList?.remove?.('is-visible');
      if (cancelClick) {
        try { this.onDragCancel?.(); } catch { }
      }
      if (wasDragMoved) {
        this.suppressItemClickUntil = Date.now() + 260;
      } else if (
        downItemIdx !== null
        && downItemIdx >= 0
        && downItemIdx < this.items.length
        && Date.now() >= this.suppressItemClickUntil
        && !this._confirmedInPointerSeq
      ) {
        this.selectAndConfirmIndex(downItemIdx);
        return;
      }
      const now = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      const recentSamples = this.velSamples.filter((s) => (now - s.t) <= 95);
      this.velSamples = [];
      const maxIdx = Math.max(0, this.items.length - 1);
      if (recentSamples.length > 0) {
        let weighted = 0;
        let weightSum = 0;
        for (let i = 0; i < recentSamples.length; i++) {
          const w = i + 1;
          weighted += recentSamples[i].v * w;
          weightSum += w;
        }
        const releaseVel = clampNum((weighted / Math.max(1, weightSum)) * 0.92, -2.2, 2.2);
        if (Math.abs(releaseVel) >= 0.055 && this.pos >= 0 && this.pos <= maxIdx) {
          this.vel = releaseVel;
          this.targetPos = null;
        } else {
          this.vel = 0;
          this.targetPos = clampNum(Math.round(this.pos), 0, maxIdx);
        }
      } else {
        this.vel = 0;
        this.targetPos = clampNum(Math.round(this.pos), 0, maxIdx);
      }
      this.renderFrame();
      this.ensureTick();
    }

    bind() {
      if (this.cardEl) {
        this.cardEl.addEventListener('keydown', (e) => {
          if (!e || e.isComposing || e.keyCode === 229) return;
          if (this._imeGuard?.isPostCompositionKeySuppressed(e)) return;
          if (e.key === 'Tab') {
            trapWheelDialogTabFocus(this.cardEl, e, this.doc);
            return;
          }
          if (e.key === 'Escape') {
            e.preventDefault?.();
            e.stopPropagation?.();
            this.onClose({ reason: 'escape' });
          }
        });
      }
      if (this.qEl) {
        this._unbindImeInput = this._imeGuard.bindInput(this.qEl);
        this.qEl.addEventListener('click', (e) => e?.stopPropagation?.());
        this.qEl.addEventListener('input', (e) => {
          this.query = e.target?.value || '';
          this.refresh();
        });
        this.qEl.addEventListener('keydown', (e) => {
          if (!e || e.isComposing || e.keyCode === 229) return;
          if (this._imeGuard?.isPostCompositionKeySuppressed(e)) {
            e.stopPropagation?.();
            return;
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === 'Escape') {
            this.handleKeydown(e);
          }
        });
      }
      if (this.chipsEl) {
        if (typeof globalThis?.AGHStripNav?.bindHorizontalWheelScroll === 'function') {
          this._disposeChipsWheel = globalThis.AGHStripNav.bindHorizontalWheelScroll(this.chipsEl);
        } else {
          const onChipsWheel = (e) => {
            if (!e || e.ctrlKey || e.metaKey) return;
            const maxScroll = Math.max(0, Math.round(Number(this.chipsEl.scrollWidth || 0) - Number(this.chipsEl.clientWidth || 0)));
            if (maxScroll <= 1) return;
            const dx = Number(e.deltaX || 0);
            const dy = Number(e.deltaY || 0);
            if (dy === 0 || Math.abs(dy) < Math.abs(dx)) return;
            const cur = Number(this.chipsEl.scrollLeft || 0);
            if ((dy > 0 && cur >= maxScroll - 1) || (dy < 0 && cur <= 1)) return;
            e.preventDefault?.();
            e.stopPropagation?.();
            this.chipsEl.scrollLeft = Math.max(0, Math.min(maxScroll, cur + dy));
          };
          this.chipsEl.addEventListener('wheel', onChipsWheel, { passive: false });
          this._disposeChipsWheel = () => { try { this.chipsEl?.removeEventListener?.('wheel', onChipsWheel); } catch { } };
        }
        this.chipsEl.addEventListener('click', (e) => {
          e?.stopPropagation?.();
          const btn = e.target?.closest?.('.ag-pw-chip');
          if (!btn) return;
          const curItem = this.getCurrentItem();
          const keepCode = curItem
            ? (this.target === 'currency' ? curItem.curCode : (curItem.code !== 'AUTO' ? curItem.code : ''))
            : '';
          this.group = btn.getAttribute('data-grp') || 'all';
          this.chipsEl.querySelectorAll?.('.ag-pw-chip')?.forEach((x) => {
            x.classList?.toggle?.('is-active', x === btn);
          });
          this.refresh(keepCode);
        });
      }
      if (this.okEl) this.okEl.addEventListener('click', (e) => { e?.stopPropagation?.(); this.confirm(); });
      if (this.cancelEl) this.cancelEl.addEventListener('click', (e) => { e?.stopPropagation?.(); this.onClose({ reason: 'cancel' }); });
      if (this.closeEl) this.closeEl.addEventListener('click', (e) => { e?.stopPropagation?.(); this.onClose({ reason: 'close' }); });

      if (this.vpEl) {
        this.vpEl.addEventListener('wheel', (e) => {
          e.preventDefault?.();
          this.targetPos = null;
          this.vel = clampNum(this.vel + ((Number(e.deltaY) || 0) / Math.max(24, this.prefs.rowH)) * 0.24, -2.6, 2.6);
          this.ensureTick();
        }, { passive: false });

        this.vpEl.addEventListener('pointerdown', (e) => {
          if (e.button !== undefined && e.button !== 0) return;
          e.preventDefault?.();
          this.dragging = true;
          this.dragMoved = false;
          this._hasPointerCapture = false;
          this._confirmedInPointerSeq = false;
          if (typeof this.vpEl.getBoundingClientRect === 'function') {
            this._vpRect = this.vpEl.getBoundingClientRect();
            this._perf.rectReads += 1;
          }
          const hitItemEl = e.target?.closest?.('.ag-pw-item');
          const rawIdx = hitItemEl?.getAttribute?.('data-wheel-index');
          this._downItemIdx = (rawIdx !== null && rawIdx !== undefined && rawIdx !== '') ? Number(rawIdx) : null;
          this.activePointerId = e.pointerId !== undefined ? e.pointerId : null;
          if (!hitItemEl && this.activePointerId !== null && typeof this.vpEl.setPointerCapture === 'function') {
            try {
              this.vpEl.setPointerCapture(this.activePointerId);
              this._hasPointerCapture = true;
            } catch { }
          }
          this.targetPos = null;
          this.vel = 0;
          this.velSamples = [];
          this.startY = Number(e.clientY) || 0;
          this.lastY = Number(e.clientY) || 0;
          this.lastMoveTime = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
          this.vpEl.classList?.add?.('is-dragging');
          try { this.vpEl.focus?.({ preventScroll: true }); } catch { }
          this.detachWindowDragListeners();
          const targetWin = this.win || this.doc;
          if (targetWin && typeof targetWin.addEventListener === 'function') {
            this._winMoveHandler = (ev) => this.handlePointerMove(ev);
            this._winUpHandler = (ev) => this.handlePointerEnd(ev);
            this._winBlurHandler = () => this.handlePointerEnd(null, { cancelClick: true });
            targetWin.addEventListener('pointermove', this._winMoveHandler);
            targetWin.addEventListener('pointerup', this._winUpHandler);
            targetWin.addEventListener('pointercancel', this._winUpHandler);
            targetWin.addEventListener('blur', this._winBlurHandler);
          }
          this.moveDot(Number(e.clientX) || 0, Number(e.clientY) || 0, true);
        });
        this.vpEl.addEventListener('pointermove', (e) => this.handlePointerMove(e));
        this.vpEl.addEventListener('pointerup', (e) => this.handlePointerEnd(e));
        this.vpEl.addEventListener('pointercancel', (e) => this.handlePointerEnd(e));
        this.vpEl.addEventListener('lostpointercapture', (e) => this.handlePointerEnd(e, { cancelClick: true }));
        this.vpEl.addEventListener('keydown', (e) => this.handleKeydown(e));
      }
    }

    moveDot(cx, cy, show) {
      if (!this.dotEl || !this.vpEl) return;
      let r = this._vpRect;
      if (!r && typeof this.vpEl.getBoundingClientRect === 'function') {
        r = this.vpEl.getBoundingClientRect();
        this._vpRect = r;
        this._perf.rectReads += 1;
      }
      if (!r) return;
      const dx = Math.round(cx - r.left);
      const dy = Math.round(cy - r.top);
      this.dotEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) translate(-50%, -50%) scale(${show ? 1 : 0.6})`;
      this.dotEl.classList?.toggle?.('is-visible', Boolean(show));
    }

    requestFrameRender() {
      if (this.destroyed || this._renderRaf) return;
      const rafFn = this.win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (!rafFn) {
        this.renderFrame();
        return;
      }
      this._renderRaf = rafFn(() => {
        this._renderRaf = 0;
        if (!this.destroyed) this.renderFrame();
      });
    }

    renderFrame() {
      this._perf.frameRenders += 1;
      const maxIdx = Math.max(0, this.items.length - 1);
      const centerIdx = clampNum(Math.round(this.pos), 0, maxIdx);
      if (centerIdx !== this.lastIdx && this.items[centerIdx]) {
        this.lastIdx = centerIdx;
        this.updatePill(this.items[centerIdx]);
      }
      if (this.nodes[centerIdx]?.id) {
        this.vpEl?.setAttribute?.('aria-activedescendant', this.nodes[centerIdx].id);
      } else {
        this.vpEl?.removeAttribute?.('aria-activedescendant');
      }

      const targetAngle = clampNum(this.vel * 38 * this.prefs.tilt, -28, 28);
      this.arrowAngle += (targetAngle - this.arrowAngle) * 0.24;
      if (Math.abs(this.arrowAngle) < 0.05) this.arrowAngle = 0;
      if (this.arrowEl) this.arrowEl.style.transform = `rotate(${this.arrowAngle.toFixed(2)}deg)`;
      if (this.pillEl) this.pillEl.classList?.toggle?.('is-scrolling', Math.abs(this.vel) > 0.07 || this.dragging);

      for (let i = 0; i < this.nodes.length; i++) {
        const dist = i - this.pos;
        const absD = Math.abs(dist);
        const n = this.nodes[i];
        const st = this._nodeStates[i] || (this._nodeStates[i] = { visible: null, selected: null, transform: '', opacity: '', filter: '' });
        const isSel = i === centerIdx;
        if (st.selected !== isSel) {
          st.selected = isSel;
          n.setAttribute?.('aria-selected', isSel ? 'true' : 'false');
        }
        if (absD > 4.4) {
          if (st.visible !== false) {
            st.visible = false;
            n.style.display = 'none';
          }
          continue;
        }
        if (st.visible !== true) {
          st.visible = true;
          n.style.display = 'flex';
        }
        const y = dist * this.prefs.rowH;
        const scale = Math.max(0.66, 1 - absD * 0.085);
        const op = Math.max(0.06, 1 - absD * 0.27);
        const rawBlur = absD < 0.14 ? 0 : Math.min(8, Math.pow(absD, 1.35) * this.prefs.blur);
        const blurTier = rawBlur < 0.45 ? 0 : (rawBlur < 1.35 ? 1 : (rawBlur < 2.45 ? 2 : 3));
        const rotX = clampNum(-dist * 10, -34, 34);
        const nextTransform = `translate3d(0, calc(-50% + ${y.toFixed(1)}px), 0) rotateX(${rotX.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
        const nextOpacity = op.toFixed(3);
        const nextFilter = blurTier > 0 ? `blur(${blurTier}px)` : 'none';
        if (st.transform !== nextTransform) { st.transform = nextTransform; n.style.transform = nextTransform; }
        if (st.opacity !== nextOpacity) { st.opacity = nextOpacity; n.style.opacity = nextOpacity; }
        if (st.filter !== nextFilter) { st.filter = nextFilter; n.style.filter = nextFilter; }
      }
    }

    needsAnimation() {
      if (this.destroyed) return false;
      if (this.dragging) return false;
      if (this.targetPos !== null) return true;
      const maxIdx = Math.max(0, this.items.length - 1);
      if (this.pos < -0.004 || this.pos > maxIdx + 0.004) return true;
      if (Math.abs(this.vel) >= 0.006) return true;
      if (Math.abs(Math.round(this.pos) - this.pos) >= 0.004) return true;
      if (Math.abs(this.arrowAngle) >= 0.05) return true;
      return false;
    }

    ensureTick() {
      if (this.destroyed || this.raf || !this.needsAnimation()) return;
      this.scheduleTick();
    }

    scheduleTick() {
      if (this.destroyed || this.raf) return;
      const rafFn = this.win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (!rafFn) return;
      this.raf = rafFn(() => {
        this.raf = 0;
        this.tick();
      });
    }

    tick() {
      if (this.destroyed) return;
      this._perf.tickCount += 1;
      const maxIdx = Math.max(0, this.items.length - 1);
      if (!this.dragging) {
        if (this.targetPos !== null) {
          const diff = this.targetPos - this.pos;
          this.vel = diff * 0.18;
          this.pos += this.vel;
          if (Math.abs(diff) < 0.005) {
            this.pos = this.targetPos;
            this.vel = 0;
            this.targetPos = null;
          }
        } else {
          this.pos += this.vel;
          this.vel *= this.prefs.damp;
          if (this.pos < 0) {
            this.pos += (0 - this.pos) * 0.25;
            this.vel *= 0.6;
          } else if (this.pos > maxIdx) {
            this.pos += (maxIdx - this.pos) * 0.25;
            this.vel *= 0.6;
          } else if (Math.abs(this.vel) < 0.045) {
            const snap = Math.round(this.pos);
            this.pos += (snap - this.pos) * 0.22;
            if (Math.abs(snap - this.pos) < 0.004 && Math.abs(this.vel) < 0.006) {
              this.pos = snap;
              this.vel = 0;
            }
          }
        }
      }
      this.renderFrame();
      if (this.needsAnimation()) {
        this.scheduleTick();
      }
    }

    destroy() {
      this.destroyed = true;
      this.dragging = false;
      this._vpRect = null;
      this.detachWindowDragListeners();
      try { this._unbindImeInput?.(); } catch { }
      this._unbindImeInput = null;
      this._imeGuard?.reset?.();
      try { this._disposeChipsWheel?.(); } catch { }
      this._disposeChipsWheel = null;
      const cafFn = this.win?.cancelAnimationFrame || (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
      if (this.raf && cafFn) {
        try { cafFn(this.raf); } catch { }
      }
      if (this._renderRaf && cafFn) {
        try { cafFn(this._renderRaf); } catch { }
      }
      this.raf = 0;
      this._renderRaf = 0;
    }
  }

  class LanguageBlurWheel {
    constructor(mount, opts = {}) {
      this.mount = mount;
      this.doc = opts.doc || (typeof document !== 'undefined' ? document : null);
      this.win = opts.win || (typeof window !== 'undefined' ? window : null);
      this.lang = normalizeLanguageCodeForFlag(opts.uiLang || opts.currentLang || opts.lang || 'zh-CN');
      this.initialLang = normalizeLanguageCodeForFlag(opts.initialLang || opts.currentLang || opts.lang || this.lang);
      this.copy = getPlanRedesignCopy(this.lang);
      this.t = typeof opts.t === 'function'
        ? opts.t
        : ((k) => (typeof globalThis !== 'undefined' && typeof globalThis.__AG_T_FOR_LANG__ === 'function'
          ? globalThis.__AG_T_FOR_LANG__(this.lang, k)
          : k));
      this._imeGuard = createImeCompositionGuard();
      this._unbindImeInput = null;
      this._disposeChipsWheel = null;
      this.title = opts.title || this.t('sidebarAccount.chooseLanguage') || 'Choose your language';
      this.prefs = normalizePlanUiPrefs({ ...(opts.prefs || {}), rowH: Number(opts.rowH) || 42, blur: Number(opts.blur) || 1.45, damp: 0.91 });
      this.onSelect = opts.onSelect || (() => { });
      this.onClose = opts.onClose || (() => { });
      this.onDragCancel = typeof opts.onDragCancel === 'function' ? opts.onDragCancel : null;
      this._idPrefix = `ag-lw-${++wheelDialogIdSeq}`;
      this.allItems = getLanguageWheelCatalog(opts.panelLanguages, this.lang);

      this.group = 'all';
      this.query = '';
      this.items = [];
      this.nodes = [];
      this.pos = 0;
      this.vel = 0;
      this.targetPos = null;
      this.dragging = false;
      this.dragMoved = false;
      this.activePointerId = null;
      this._hasPointerCapture = false;
      this._downItemIdx = null;
      this.lastMoveTime = 0;
      this.velSamples = [];
      this.suppressItemClickUntil = 0;
      this._lastHandledMoveEvent = null;
      this._lastHandledEndEvent = null;
      this._winMoveHandler = null;
      this._winUpHandler = null;
      this._winBlurHandler = null;
      this.arrowAngle = 0;
      this.lastIdx = -1;
      this.destroyed = false;
      this.raf = 0;
      this._renderRaf = 0;
      this._vpRect = null;
      this._nodeStates = [];

      this.build();
      this.refresh(this.initialLang);
      this.bind();
      this.renderFrame();
    }

    getGroupLabel(gk) {
      const g = this.copy?.groups || {};
      if (gk === 'americas_mea') {
        const am = g.americas || 'Americas';
        const mea = g.mea || 'MEA';
        return `${am} & ${mea}`;
      }
      return g[gk] || gk;
    }

    build() {
      const isRtl = this.lang === 'ar';
      const searchPh = this.t('sidebarAccount.searchLanguages') || 'Search languages';
      const closeLabel = this.t('common.close') || this.copy.wheelCloseAria || 'Close';
      const chipsHtml = LANGUAGE_WHEEL_GROUP_ORDER.map((gk) =>
        `<button class="ag-pw-chip${gk === 'all' ? ' is-active' : ''}" data-grp="${gk}" type="button">${escapeHtmlText(this.getGroupLabel(gk))}</button>`
      ).join('');

      this.mount.innerHTML = `
        <div class="ag-pw-card ag-lang-wheel-card" role="dialog" dir="${isRtl ? 'rtl' : 'ltr'}" lang="${escapeHtmlText(this.lang)}" aria-label="${escapeHtmlText(this.title)}" data-wheel-target="language">
          <div class="ag-pw-top">
            <div class="ag-pw-head-row">
              <div style="display:flex;align-items:center;gap:8px;min-width:0">
                <span class="ag-pw-title">${escapeHtmlText(this.title)}</span>
                <span class="ag-pw-count" data-r="cnt">${this.allItems.length}</span>
              </div>
              <button class="ag-pw-close-btn" data-r="close" type="button" aria-label="${escapeHtmlText(closeLabel)}">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>
              </button>
            </div>
            <div class="ag-pw-search-wrap">
              <svg class="ag-pw-search-icon" viewBox="0 0 16 16" fill="none"><circle cx="7" cy="7" r="4.8" stroke="currentColor" stroke-width="1.5"/><path d="M10.8 10.8L14 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
              <input class="ag-pw-search" data-r="q" type="search" placeholder="${escapeHtmlText(searchPh)}" aria-label="${escapeHtmlText(searchPh)}" />
            </div>
            <div class="ag-pw-chips" data-native-scrollbar="true" data-r="chips">${chipsHtml}</div>
          </div>
          <div class="ag-pw-viewport" data-r="vp" tabindex="0" role="listbox" aria-label="${escapeHtmlText(this.title)}">
            <div class="ag-pw-arrow-wrap">
              <svg class="ag-pw-arrow-svg" data-r="arrow" viewBox="0 0 24 24" fill="none"><path d="M4 12h15M13 6l6 6-6 6" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </div>
            <div class="ag-pw-items-layer" data-r="layer"></div>
            <button type="button" class="ag-pw-float-pill" data-r="pill"></button>
            <div class="ag-pw-touch-dot" data-r="dot"></div>
          </div>
          <div class="ag-pw-footer">
            <span class="ag-pw-foot-hint" data-r="hint"></span>
            <div class="ag-pw-foot-actions">
              <button class="ag-pw-cancel-btn" data-r="cancel" type="button">${escapeHtmlText(this.copy.wheelCancel || 'Cancel')}</button>
              <button class="ag-pw-confirm-btn" data-r="ok" type="button">${escapeHtmlText(this.copy.wheelConfirm || 'Confirm')}</button>
            </div>
          </div>
        </div>
      `;
      const q = (sel) => (typeof this.mount.querySelector === 'function' ? this.mount.querySelector(sel) : null);
      this.cardEl = q('.ag-pw-card');
      this.qEl = q('[data-r="q"]');
      this.cntEl = q('[data-r="cnt"]');
      this.chipsEl = q('[data-r="chips"]');
      this.vpEl = q('[data-r="vp"]');
      this.layerEl = q('[data-r="layer"]');
      this.arrowEl = q('[data-r="arrow"]');
      this.pillEl = q('[data-r="pill"]');
      this.dotEl = q('[data-r="dot"]');
      this.hintEl = q('[data-r="hint"]');
      this.okEl = q('[data-r="ok"]');
      this.cancelEl = q('[data-r="cancel"]');
      this.closeEl = q('[data-r="close"]');
    }

    filterItems() {
      const q = String(this.query || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
      return this.allItems.filter((item) => {
        if (this.group === 'hot' && !item.hot) return false;
        if (this.group !== 'all' && this.group !== 'hot' && item.group !== this.group) return false;
        if (!q) return true;
        return item.searchIndex.includes(q);
      });
    }

    refresh(keepCode) {
      const list = this.filterItems();
      this.items = list;
      if (this.cntEl) this.cntEl.textContent = String(list.length);
      if (!this.layerEl) return;
      this.layerEl.innerHTML = '';
      this.nodes = [];
      this._nodeStates = [];
      if (!list.length) {
        const emptyMsg = this.t('sidebarAccount.noLanguages') || this.copy.wheelEmpty || 'No matching languages';
        this.layerEl.innerHTML = `<div class="ag-pw-empty" role="status">${escapeHtmlText(emptyMsg)}</div>`;
        this.vpEl?.setAttribute?.('data-wheel-wrap', 'empty');
        this.vpEl?.removeAttribute?.('aria-activedescendant');
        if (this.pillEl) this.pillEl.hidden = true;
        return;
      }
      this.vpEl?.setAttribute?.('data-wheel-wrap', this.isCircular() ? 'circular' : 'linear');
      if (this.pillEl) this.pillEl.hidden = false;
      list.forEach((item, idx) => {
        const el = this.doc.createElement('button');
        el.type = 'button';
        el.className = 'ag-pw-item';
        el.id = `${this._idPrefix}-opt-${idx}-${String(item.code || idx).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        el.tabIndex = -1;
        el.setAttribute('tabindex', '-1');
        el.setAttribute('role', 'option');
        el.setAttribute('data-lang-code', item.code);
        el.setAttribute('data-flag-code', item.flagCode);
        el.setAttribute('data-wheel-index', String(idx));
        el.style.border = '0';
        el.style.background = 'transparent';
        el.style.padding = '0';
        el.style.textAlign = 'start';
        el.innerHTML = `${renderLanguageFlagSvg(item.code, 24)}<span class="ag-lw-item-text"><span class="ag-lw-native" lang="${escapeHtmlText(item.code)}">${escapeHtmlText(item.nativeLabel)}</span><small class="ag-lw-sub" lang="en">${escapeHtmlText(item.enLabel)}</small></span>`;
        el.addEventListener('click', (e) => {
          if (this.dragMoved || Date.now() < this.suppressItemClickUntil) {
            e?.stopPropagation?.();
            return;
          }
          e?.stopPropagation?.();
          this.handleItemClick(idx);
        });
        this.layerEl.appendChild(el);
        this.nodes.push(el);
        this._nodeStates.push({ visible: null, selected: null, transform: '', opacity: '', filter: '' });
      });

      let initIdx = 0;
      if (keepCode) {
        const found = list.findIndex((x) => x.code === keepCode);
        if (found >= 0) initIdx = found;
      }
      this.pos = initIdx;
      this.targetPos = null;
      this.vel = 0;
      this.lastIdx = -1;
      this.updatePill(list[initIdx]);
      this.renderFrame();
    }

    isCircular() {
      return this.items.length >= 5;
    }

    wrapPos(p) {
      const n = this.items.length;
      if (n <= 0) return 0;
      return ((p % n) + n) % n;
    }

    shortestDist(idx, pos) {
      const n = this.items.length;
      if (n <= 0) return 0;
      let d = idx - this.wrapPos(pos);
      if (d > n / 2) d -= n;
      if (d < -n / 2) d += n;
      return d;
    }

    getCurrentIndex() {
      const n = this.items.length;
      if (!n) return -1;
      const raw = Math.round(this.targetPos !== null ? this.targetPos : this.pos);
      return this.isCircular() ? (((raw % n) + n) % n) : clampNum(raw, 0, n - 1);
    }

    getCurrentItem() {
      const idx = this.getCurrentIndex();
      return idx >= 0 ? (this.items[idx] || null) : null;
    }

    handleItemClick(idx) {
      if (!this.items.length) return;
      const safeIdx = clampNum(Number(idx) || 0, 0, this.items.length - 1);
      this.confirmIndex(safeIdx);
    }

    confirmIndex(idx) {
      const safeIdx = clampNum(Number(idx) || 0, 0, this.items.length - 1);
      const item = this.items[safeIdx];
      if (!item) return;
      this.pos = safeIdx;
      this.targetPos = null;
      this.vel = 0;
      this.lastIdx = safeIdx;
      this.updatePill(item);
      this.renderFrame();
      this.onSelect(item.code, item);
    }

    confirm() {
      const idx = this.getCurrentIndex();
      if (idx >= 0) this.confirmIndex(idx);
    }

    updatePill(item) {
      if (!item || !this.pillEl) return;
      this.pillEl.setAttribute('data-focused-lang', item.code);
      this.pillEl.innerHTML = `
        <div class="ag-pw-pill-left">
          ${renderLanguageFlagSvg(item.code, 22)}
          <div class="ag-pw-pill-meta">
            <span class="ag-pw-pill-name" lang="${escapeHtmlText(item.code)}">${escapeHtmlText(item.nativeLabel)}</span>
            <span class="ag-pw-pill-sub" lang="en">${escapeHtmlText(item.enLabel)}</span>
          </div>
        </div>
        <div class="ag-pw-pill-right">
          <span class="ag-lw-iso-badge">${escapeHtmlText(item.code.toUpperCase())}</span>
        </div>
      `;
      if (this.hintEl) {
        this.hintEl.textContent = `${item.nativeLabel} · ${item.code}`;
      }
    }

    jumpToIndex(idx) {
      const n = this.items.length;
      if (!n) return;
      const next = clampNum(idx, 0, n - 1);
      this.targetPos = next;
      this.pos = next;
      this.vel = 0;
      this.lastIdx = next;
      this.updatePill(this.items[next]);
      this.renderFrame();
    }

    stepBy(delta) {
      const n = this.items.length;
      if (!n) return;
      const base = this.targetPos !== null ? this.targetPos : Math.round(this.pos);
      const next = this.isCircular()
        ? (((base + delta) % n) + n) % n
        : clampNum(base + delta, 0, n - 1);
      this.jumpToIndex(next);
    }

    isImeKeySuppressed(e) {
      if (!e) return false;
      if (e.isComposing || e.keyCode === 229) return true;
      return Boolean(this._imeGuard?.isPostCompositionKeySuppressed(e));
    }

    handleKeydown(e) {
      if (!e) return;
      if (e.isComposing || e.keyCode === 229) return;
      if (this._imeGuard?.isPostCompositionKeySuppressed(e)) {
        e.stopPropagation?.();
        return;
      }
      if (e.key === 'ArrowDown') { e.preventDefault?.(); this.stepBy(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault?.(); this.stepBy(-1); }
      else if (e.key === 'Home') { e.preventDefault?.(); if (this.items.length) this.jumpToIndex(0); }
      else if (e.key === 'End') { e.preventDefault?.(); if (this.items.length) this.jumpToIndex(this.items.length - 1); }
      else if (e.key === 'Enter') { e.preventDefault?.(); this.confirm(); }
      else if (e.key === 'Escape') { e.preventDefault?.(); e.stopPropagation?.(); this.onClose({ reason: 'escape' }); }
    }

    detachWindowDragListeners() {
      const targetWin = this.win || this.doc;
      if (targetWin && typeof targetWin.removeEventListener === 'function') {
        if (this._winMoveHandler) { try { targetWin.removeEventListener('pointermove', this._winMoveHandler); } catch { } }
        if (this._winUpHandler) {
          try { targetWin.removeEventListener('pointerup', this._winUpHandler); } catch { }
          try { targetWin.removeEventListener('pointercancel', this._winUpHandler); } catch { }
        }
        if (this._winBlurHandler) {
          try { targetWin.removeEventListener('blur', this._winBlurHandler); } catch { }
        }
      }
      this._winMoveHandler = null;
      this._winUpHandler = null;
      this._winBlurHandler = null;
    }

    handlePointerMove(e) {
      if (!this.dragging || !e || this._lastHandledMoveEvent === e) return;
      if (this.activePointerId !== null && e.pointerId !== undefined && e.pointerId !== this.activePointerId) return;
      this._lastHandledMoveEvent = e;
      if (typeof e.buttons === 'number' && e.buttons === 0) {
        this.handlePointerEnd(e, { cancelClick: true });
        return;
      }
      const cy = Number(e.clientY) || 0;
      const cx = Number(e.clientX) || 0;
      const dy = cy - this.lastY;
      if (Math.abs(cy - this.startY) > 4 && !this.dragMoved) {
        this.dragMoved = true;
        if (!this._hasPointerCapture && this.activePointerId !== null && this.vpEl?.setPointerCapture) {
          try { this.vpEl.setPointerCapture(this.activePointerId); this._hasPointerCapture = true; } catch { }
        }
      }
      this.lastY = cy;
      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const dt = Math.max(4, now - (this.lastMoveTime || now));
      this.lastMoveTime = now;
      const maxIdx = Math.max(0, this.items.length - 1);
      const circular = this.isCircular();
      const rawStep = -dy / Math.max(24, this.prefs.rowH);
      const overEdge = !circular && ((this.pos < 0 && rawStep < 0) || (this.pos > maxIdx && rawStep > 0));
      const step = overEdge ? rawStep * 0.35 : rawStep;
      this.pos += step;
      const frameVel = clampNum((step / dt) * 16.67, -2.4, 2.4);
      this.vel = frameVel * 0.85;
      this.velSamples.push({ v: frameVel, t: now });
      if (this.velSamples.length > 5) this.velSamples.shift();
      this.moveDot(cx, cy, true);
      this.requestFrameRender();
    }

    handlePointerEnd(e, endOpts = {}) {
      if (!this.dragging) return;
      if (e && this._lastHandledEndEvent === e) return;
      if (e && this.activePointerId !== null && e.pointerId !== undefined && e.pointerId !== this.activePointerId) return;
      this._lastHandledEndEvent = e || null;
      const cancelClick = Boolean(endOpts && endOpts.cancelClick);
      const pid = this.activePointerId;
      const hadCapture = this._hasPointerCapture;
      const downItemIdx = cancelClick ? null : this._downItemIdx;
      const wasDragMoved = this.dragMoved;
      this.dragging = false;
      this.dragMoved = false;
      this.activePointerId = null;
      this._hasPointerCapture = false;
      this._downItemIdx = null;
      this._vpRect = null;
      this.detachWindowDragListeners();
      if (hadCapture && pid !== null && this.vpEl?.releasePointerCapture) {
        try { this.vpEl.releasePointerCapture(pid); } catch { }
      }
      this.vpEl?.classList?.remove?.('is-dragging');
      this.dotEl?.classList?.remove?.('is-visible');
      if (cancelClick) {
        try { this.onDragCancel?.(); } catch { }
      }
      if (wasDragMoved) {
        this.suppressItemClickUntil = Date.now() + 260;
      } else if (downItemIdx !== null && downItemIdx >= 0 && downItemIdx < this.items.length) {
        this.suppressItemClickUntil = Date.now() + 260;
        this.handleItemClick(downItemIdx);
        return;
      }
      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const recent = this.velSamples.filter((s) => (now - s.t) <= 95);
      this.velSamples = [];
      const maxIdx = Math.max(0, this.items.length - 1);
      const circular = this.isCircular();
      if (recent.length > 0) {
        let weighted = 0;
        let wSum = 0;
        for (let i = 0; i < recent.length; i++) { weighted += recent[i].v * (i + 1); wSum += (i + 1); }
        const relVel = clampNum((weighted / Math.max(1, wSum)) * 0.92, -2.2, 2.2);
        if (Math.abs(relVel) >= 0.055 && (circular || (this.pos >= 0 && this.pos <= maxIdx))) {
          this.vel = relVel;
          this.targetPos = null;
        } else {
          this.vel = 0;
          this.targetPos = circular ? Math.round(this.pos) : clampNum(Math.round(this.pos), 0, maxIdx);
        }
      } else {
        this.vel = 0;
        this.targetPos = circular ? Math.round(this.pos) : clampNum(Math.round(this.pos), 0, maxIdx);
      }
      this.renderFrame();
      this.ensureTick();
    }

    moveDot(cx, cy, show) {
      if (!this.dotEl || !this.vpEl) return;
      let r = this._vpRect;
      if (!r && this.vpEl.getBoundingClientRect) { r = this.vpEl.getBoundingClientRect(); this._vpRect = r; }
      if (!r) return;
      const dx = Math.round(cx - r.left);
      const dy = Math.round(cy - r.top);
      this.dotEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) translate(-50%, -50%) scale(${show ? 1 : 0.6})`;
      this.dotEl.classList?.toggle?.('is-visible', Boolean(show));
    }

    requestFrameRender() {
      if (this.destroyed || this._renderRaf) return;
      const rafFn = this.win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (!rafFn) { this.renderFrame(); return; }
      this._renderRaf = rafFn(() => { this._renderRaf = 0; if (!this.destroyed) this.renderFrame(); });
    }

    renderFrame() {
      const n = this.items.length;
      const maxIdx = Math.max(0, n - 1);
      const circular = this.isCircular();
      const centerIdx = n ? (circular ? (((Math.round(this.pos) % n) + n) % n) : clampNum(Math.round(this.pos), 0, maxIdx)) : -1;
      if (centerIdx >= 0 && centerIdx !== this.lastIdx && this.items[centerIdx]) {
        this.lastIdx = centerIdx;
        this.updatePill(this.items[centerIdx]);
      }
      if (centerIdx >= 0 && this.nodes[centerIdx]?.id) {
        this.vpEl?.setAttribute?.('aria-activedescendant', this.nodes[centerIdx].id);
      } else {
        this.vpEl?.removeAttribute?.('aria-activedescendant');
      }
      const targetAngle = clampNum(this.vel * 38 * this.prefs.tilt, -28, 28);
      this.arrowAngle += (targetAngle - this.arrowAngle) * 0.24;
      if (Math.abs(this.arrowAngle) < 0.05) this.arrowAngle = 0;
      if (this.arrowEl) {
        const flip = this.lang === 'ar' ? 'scaleX(-1) ' : '';
        this.arrowEl.style.transform = `${flip}rotate(${this.arrowAngle.toFixed(2)}deg)`;
      }
      if (this.pillEl) this.pillEl.classList?.toggle?.('is-scrolling', Math.abs(this.vel) > 0.07 || this.dragging);

      for (let i = 0; i < this.nodes.length; i++) {
        const dist = circular ? this.shortestDist(i, this.pos) : (i - this.pos);
        const absD = Math.abs(dist);
        const nEl = this.nodes[i];
        const st = this._nodeStates[i] || (this._nodeStates[i] = { visible: null, selected: null, transform: '', opacity: '', filter: '' });
        const isSel = i === centerIdx;
        if (st.selected !== isSel) {
          st.selected = isSel;
          nEl.setAttribute?.('aria-selected', isSel ? 'true' : 'false');
          nEl.classList?.toggle?.('is-focused', isSel);
        }
        if (absD > 3.6) {
          if (st.visible !== false) { st.visible = false; nEl.style.display = 'none'; }
          continue;
        }
        if (st.visible !== true) { st.visible = true; nEl.style.display = 'flex'; }
        const y = dist * this.prefs.rowH;
        const scale = Math.max(0.70, 1 - absD * 0.085);
        const op = Math.max(0.12, 1 - absD * 0.28);
        const rawBlur = absD < 0.14 ? 0 : Math.min(4.6, Math.pow(absD, 1.15) * this.prefs.blur);
        const blurTier = rawBlur < 0.45 ? 0 : (rawBlur < 1.35 ? 1 : (rawBlur < 2.45 ? 2 : 3));
        const rotX = clampNum(-dist * 10, -34, 34);
        const nextTransform = `translate3d(0, calc(-50% + ${y.toFixed(1)}px), 0) rotateX(${rotX.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
        const nextOpacity = op.toFixed(3);
        const nextFilter = blurTier > 0 ? `blur(${blurTier}px)` : 'none';
        if (st.transform !== nextTransform) { st.transform = nextTransform; nEl.style.transform = nextTransform; }
        if (st.opacity !== nextOpacity) { st.opacity = nextOpacity; nEl.style.opacity = nextOpacity; }
        if (st.filter !== nextFilter) { st.filter = nextFilter; nEl.style.filter = nextFilter; }
      }
    }

    needsAnimation() {
      if (this.destroyed || this.dragging) return false;
      if (this.targetPos !== null) return true;
      const maxIdx = Math.max(0, this.items.length - 1);
      if (!this.isCircular() && (this.pos < -0.004 || this.pos > maxIdx + 0.004)) return true;
      if (Math.abs(this.vel) >= 0.006) return true;
      if (Math.abs(Math.round(this.pos) - this.pos) >= 0.004) return true;
      if (Math.abs(this.arrowAngle) >= 0.05) return true;
      return false;
    }

    ensureTick() {
      if (this.destroyed || this.raf || !this.needsAnimation()) return;
      this.scheduleTick();
    }

    scheduleTick() {
      if (this.destroyed || this.raf) return;
      const rafFn = this.win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (!rafFn) return;
      this.raf = rafFn(() => { this.raf = 0; this.tick(); });
    }

    tick() {
      if (this.destroyed) return;
      const maxIdx = Math.max(0, this.items.length - 1);
      const circular = this.isCircular();
      if (!this.dragging) {
        if (this.targetPos !== null) {
          const diff = this.targetPos - this.pos;
          this.vel = diff * 0.20;
          this.pos += this.vel;
          if (Math.abs(diff) < 0.006) {
            this.pos = circular ? this.wrapPos(this.targetPos) : this.targetPos;
            this.vel = 0;
            this.targetPos = null;
          }
        } else {
          this.pos += this.vel;
          this.vel *= this.prefs.damp;
          if (!circular && this.pos < 0) { this.pos += (0 - this.pos) * 0.25; this.vel *= 0.6; }
          else if (!circular && this.pos > maxIdx) { this.pos += (maxIdx - this.pos) * 0.25; this.vel *= 0.6; }
          else if (Math.abs(this.vel) < 0.045) {
            const snap = Math.round(this.pos);
            this.pos += (snap - this.pos) * 0.22;
            if (Math.abs(snap - this.pos) < 0.004 && Math.abs(this.vel) < 0.006) {
              this.pos = circular ? this.wrapPos(snap) : snap;
              this.vel = 0;
            }
          }
        }
      }
      this.renderFrame();
      if (this.needsAnimation()) this.scheduleTick();
    }

    bind() {
      if (this.cardEl) {
        this.cardEl.addEventListener('keydown', (e) => {
          if (!e || e.isComposing || e.keyCode === 229) return;
          if (this._imeGuard?.isPostCompositionKeySuppressed(e)) return;
          if (e.key === 'Tab') {
            trapWheelDialogTabFocus(this.cardEl, e, this.doc);
            return;
          }
          if (e.key === 'Escape') { e.preventDefault?.(); e.stopPropagation?.(); this.onClose({ reason: 'escape' }); }
        });
      }
      if (this.qEl) {
        this._unbindImeInput = this._imeGuard.bindInput(this.qEl);
        this.qEl.addEventListener('click', (e) => e?.stopPropagation?.());
        this.qEl.addEventListener('input', (e) => { this.query = e.target?.value || ''; this.refresh(); });
        this.qEl.addEventListener('keydown', (e) => {
          if (!e || e.isComposing || e.keyCode === 229) return;
          if (this._imeGuard?.isPostCompositionKeySuppressed(e)) {
            e.stopPropagation?.();
            return;
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === 'Escape') this.handleKeydown(e);
        });
      }
      if (this.chipsEl) {
        if (typeof globalThis?.AGHStripNav?.bindHorizontalWheelScroll === 'function') {
          this._disposeChipsWheel = globalThis.AGHStripNav.bindHorizontalWheelScroll(this.chipsEl);
        } else {
          const onChipsWheel = (e) => {
            if (!e || e.ctrlKey || e.metaKey) return;
            const maxScroll = Math.max(0, Math.round(Number(this.chipsEl.scrollWidth || 0) - Number(this.chipsEl.clientWidth || 0)));
            if (maxScroll <= 1) return;
            const dx = Number(e.deltaX || 0);
            const dy = Number(e.deltaY || 0);
            if (dy === 0 || Math.abs(dy) < Math.abs(dx)) return;
            const cur = Number(this.chipsEl.scrollLeft || 0);
            if ((dy > 0 && cur >= maxScroll - 1) || (dy < 0 && cur <= 1)) return;
            e.preventDefault?.();
            e.stopPropagation?.();
            this.chipsEl.scrollLeft = Math.max(0, Math.min(maxScroll, cur + dy));
          };
          this.chipsEl.addEventListener('wheel', onChipsWheel, { passive: false });
          this._disposeChipsWheel = () => { try { this.chipsEl?.removeEventListener?.('wheel', onChipsWheel); } catch { } };
        }
        this.chipsEl.addEventListener('click', (e) => {
          e?.stopPropagation?.();
          const btn = e.target?.closest?.('.ag-pw-chip');
          if (!btn) return;
          const curItem = this.getCurrentItem();
          this.group = btn.getAttribute('data-grp') || 'all';
          this.chipsEl.querySelectorAll?.('.ag-pw-chip')?.forEach((x) => x.classList?.toggle?.('is-active', x === btn));
          this.refresh(curItem?.code || this.lang);
        });
      }
      if (this.pillEl) {
        this.pillEl.addEventListener('pointerdown', (e) => e?.stopPropagation?.());
        this.pillEl.addEventListener('click', (e) => { e?.stopPropagation?.(); this.confirm(); });
      }
      if (this.okEl) this.okEl.addEventListener('click', (e) => { e?.stopPropagation?.(); this.confirm(); });
      if (this.cancelEl) this.cancelEl.addEventListener('click', (e) => { e?.stopPropagation?.(); this.onClose({ reason: 'cancel' }); });
      if (this.closeEl) this.closeEl.addEventListener('click', (e) => { e?.stopPropagation?.(); this.onClose({ reason: 'close' }); });

      if (this.vpEl) {
        this.vpEl.addEventListener('wheel', (e) => {
          e.preventDefault?.();
          this.targetPos = null;
          this.vel = clampNum(this.vel + ((Number(e.deltaY) || 0) / Math.max(24, this.prefs.rowH)) * 0.24, -2.6, 2.6);
          this.ensureTick();
        }, { passive: false });

        this.vpEl.addEventListener('pointerdown', (e) => {
          if (e.button !== undefined && e.button !== 0) return;
          if (e.target?.closest?.('.ag-pw-float-pill')) return;
          e.preventDefault?.();
          this.dragging = true;
          this.dragMoved = false;
          this._hasPointerCapture = false;
          if (this.vpEl.getBoundingClientRect) this._vpRect = this.vpEl.getBoundingClientRect();
          const hitItemEl = e.target?.closest?.('.ag-pw-item');
          const rawIdx = hitItemEl?.getAttribute?.('data-wheel-index');
          this._downItemIdx = (rawIdx !== null && rawIdx !== undefined && rawIdx !== '') ? Number(rawIdx) : null;
          this.activePointerId = e.pointerId !== undefined ? e.pointerId : null;
          if (this.activePointerId !== null && typeof this.vpEl.setPointerCapture === 'function') {
            try {
              this.vpEl.setPointerCapture(this.activePointerId);
              this._hasPointerCapture = true;
            } catch { }
          }
          this.targetPos = null;
          this.vel = 0;
          this.velSamples = [];
          this.startY = Number(e.clientY) || 0;
          this.lastY = Number(e.clientY) || 0;
          this.lastMoveTime = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
          this.vpEl.classList?.add?.('is-dragging');
          try { this.vpEl.focus?.({ preventScroll: true }); } catch { }
          this.detachWindowDragListeners();
          const targetWin = this.win || this.doc;
          if (targetWin && typeof targetWin.addEventListener === 'function') {
            this._winMoveHandler = (ev) => this.handlePointerMove(ev);
            this._winUpHandler = (ev) => this.handlePointerEnd(ev);
            this._winBlurHandler = () => this.handlePointerEnd(null, { cancelClick: true });
            targetWin.addEventListener('pointermove', this._winMoveHandler);
            targetWin.addEventListener('pointerup', this._winUpHandler);
            targetWin.addEventListener('pointercancel', this._winUpHandler);
            targetWin.addEventListener('blur', this._winBlurHandler);
          }
          this.moveDot(Number(e.clientX) || 0, Number(e.clientY) || 0, true);
        });
        this.vpEl.addEventListener('pointermove', (e) => this.handlePointerMove(e));
        this.vpEl.addEventListener('pointerup', (e) => this.handlePointerEnd(e));
        this.vpEl.addEventListener('pointercancel', (e) => this.handlePointerEnd(e));
        this.vpEl.addEventListener('lostpointercapture', (e) => this.handlePointerEnd(e, { cancelClick: true }));
        this.vpEl.addEventListener('keydown', (e) => this.handleKeydown(e));
      }
    }

    destroy() {
      this.destroyed = true;
      this.dragging = false;
      this._vpRect = null;
      this.detachWindowDragListeners();
      try { this._unbindImeInput?.(); } catch { }
      this._unbindImeInput = null;
      this._imeGuard?.reset?.();
      try { this._disposeChipsWheel?.(); } catch { }
      this._disposeChipsWheel = null;
      const cafFn = this.win?.cancelAnimationFrame || (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
      if (this.raf && cafFn) { try { cafFn(this.raf); } catch { } }
      if (this._renderRaf && cafFn) { try { cafFn(this._renderRaf); } catch { } }
      this.raf = 0;
      this._renderRaf = 0;
    }
  }

  let activeStandaloneLangWheelClose = null;

  function openLanguageWheelPopover(opts = {}) {
    const doc = opts.doc || (typeof document !== 'undefined' ? document : null);
    const win = opts.win || (typeof window !== 'undefined' ? window : null);
    if (!doc || typeof doc.createElement !== 'function') return null;
    if (typeof activeStandaloneLangWheelClose === 'function') {
      try { activeStandaloneLangWheelClose({ restoreFocus: false }); } catch { }
    }
    const triggerEl = opts.triggerEl || null;
    const theme = opts.theme === 'light' ? 'light' : 'dark';
    const rootNode = (triggerEl && typeof triggerEl.getRootNode === 'function') ? triggerEl.getRootNode() : null;

    const bodyHost = doc.body || doc.documentElement;
    let portalHost = null;
    let mountHost = null;
    let styleHost = null;
    if (bodyHost && typeof bodyHost.appendChild === 'function') {
      portalHost = doc.createElement('div');
      portalHost.setAttribute('data-ag-plan-wheel-portal', 'language');
      portalHost.setAttribute('data-ag-plugin-i18n', 'true');
      portalHost.setAttribute('data-ag-ws-owned', 'true');
      portalHost.setAttribute('data-ag-meter-ui', 'true');
      if (portalHost.style) {
        portalHost.style.cssText = 'position:fixed!important;inset:0!important;margin:0!important;padding:0!important;border:0!important;overflow:visible!important;pointer-events:none!important;z-index:2147483000!important;';
      }
      if (typeof portalHost.attachShadow === 'function') {
        try {
          mountHost = portalHost.attachShadow({ mode: 'open' });
          styleHost = mountHost;
        } catch {
          mountHost = portalHost;
          styleHost = doc.head || bodyHost;
        }
      } else {
        mountHost = portalHost;
        styleHost = doc.head || bodyHost;
      }
      bodyHost.appendChild(portalHost);
    } else {
      mountHost = (rootNode && rootNode !== doc && typeof rootNode.appendChild === 'function')
        ? rootNode
        : bodyHost;
      styleHost = mountHost === doc.body ? doc.head : mountHost;
    }
    if (!mountHost || typeof mountHost.appendChild !== 'function') {
      try { portalHost?.remove?.(); } catch { }
      return null;
    }

    ensurePlanRedesignStyles(styleHost, doc);
    const backdrop = doc.createElement('div');
    backdrop.className = 'ag-pw-backdrop';
    backdrop.setAttribute('data-plan-wheel-backdrop', 'language');
    backdrop.setAttribute('data-theme', theme);
    backdrop.setAttribute('aria-hidden', 'true');

    const box = doc.createElement('div');
    box.className = 'ag-plan-wheel-floating';
    box.setAttribute('data-plan-wheel-overlay', 'language');
    box.setAttribute('data-theme', theme);
    box.setAttribute('data-ag-plugin-i18n', 'true');
    if (box.style) {
      if (typeof box.style.setProperty === 'function') {
        box.style.setProperty('pointer-events', 'auto', 'important');
      } else {
        box.style.pointerEvents = 'auto';
      }
      try {
        if (typeof win?.getComputedStyle === 'function' && triggerEl) {
          const cs = win.getComputedStyle(triggerEl);
          for (const vName of ['--ag-host-accent', '--ag-host-accent-text', '--ag-host-accent-fg', '--ag-host-font-family']) {
            const val = cs?.getPropertyValue?.(vName)?.trim();
            if (val && typeof box.style.setProperty === 'function') box.style.setProperty(vName, val);
          }
        }
      } catch { }
    }

    let pointerStartedInside = false;
    let suppressOutsideClickUntil = 0;
    let wheelInst = null;
    let closed = false;

    const isInside = (ev) => {
      const path = typeof ev?.composedPath === 'function' ? ev.composedPath() : [];
      if (path.includes(box)) return true;
      if (triggerEl && (path.includes(triggerEl) || ev?.target === triggerEl)) return true;
      return Boolean(ev?.target && box.contains && box.contains(ev.target));
    };

    const resolveVisualScopeRect = (vw, vh) => {
      const pad = 16;
      const vp = { left: pad, top: pad, right: Math.max(pad + 1, vw - pad), bottom: Math.max(pad + 1, vh - pad) };
      let hLeft = vp.left;
      let hRight = vp.right;
      let vTop = vp.top;
      let vBottom = vp.bottom;
      try {
        const scopeCandidate = opts.scopeEl
          || triggerEl?.closest?.('.ag-ns-page, .ag-ns-main, [data-ag-settings-page]')
          || (rootNode && rootNode !== doc ? rootNode.host : null);
        if (scopeCandidate && typeof scopeCandidate.getBoundingClientRect === 'function') {
          const sr = scopeCandidate.getBoundingClientRect();
          if (sr && sr.width >= 300) {
            const scs = typeof win?.getComputedStyle === 'function' ? win.getComputedStyle(scopeCandidate) : null;
            const padL = Math.max(0, Number.parseFloat(scs?.paddingLeft) || 0);
            const padR = Math.max(0, Number.parseFloat(scs?.paddingRight) || 0);
            const innerL = (sr.width - padL - padR >= 300) ? (sr.left + padL) : sr.left;
            const innerR = (sr.width - padL - padR >= 300) ? (sr.right - padR) : sr.right;
            const cl = Math.max(vp.left, innerL);
            const cr = Math.min(vp.right, innerR);
            if (cr - cl >= 300) {
              hLeft = cl;
              hRight = cr;
            }
          }
        }
        let cur = scopeCandidate || triggerEl || null;
        let hops = 0;
        while (cur && hops < 16) {
          if (cur !== doc.body && cur !== doc.documentElement && typeof cur.getBoundingClientRect === 'function') {
            const r = cur.getBoundingClientRect();
            const cs = typeof win?.getComputedStyle === 'function' ? win.getComputedStyle(cur) : null;
            const ovY = cs?.overflowY || cs?.overflow || '';
            const ovX = cs?.overflowX || cs?.overflow || '';
            const clipsY = /auto|scroll|hidden|clip/i.test(ovY) || cur.id === 'ag-cm-host-settings-page';
            const clipsX = /auto|scroll|hidden|clip/i.test(ovX) || cur.id === 'ag-cm-host-settings-page';
            if (clipsY && r && r.height >= 260) {
              const nextTop = Math.max(vTop, r.top);
              const nextBottom = Math.min(vBottom, r.bottom);
              if (nextBottom - nextTop >= 260) {
                vTop = nextTop;
                vBottom = nextBottom;
              }
            }
            if (clipsX && r && r.width >= 320) {
              const nextLeft = Math.max(hLeft, r.left);
              const nextRight = Math.min(hRight, r.right);
              if (nextRight - nextLeft >= 320) {
                hLeft = nextLeft;
                hRight = nextRight;
              }
            }
          }
          let next = cur.parentElement || null;
          if (!next && cur.host) next = cur.host;
          if (!next && typeof cur.getRootNode === 'function') {
            const rn = cur.getRootNode();
            if (rn && rn !== cur && rn.host) next = rn.host;
          }
          cur = next;
          hops += 1;
        }
      } catch { }
      return {
        left: hLeft,
        top: vTop,
        right: hRight,
        bottom: vBottom,
        width: Math.max(1, hRight - hLeft),
        height: Math.max(1, vBottom - vTop)
      };
    };

    const positionBox = () => {
      if (closed) return;
      const vw = Number(win?.innerWidth) || 1280;
      const vh = Number(win?.innerHeight) || 800;
      const pad = 16;
      const measuredRect = typeof box.getBoundingClientRect === 'function' ? box.getBoundingClientRect() : null;
      const measuredW = Math.round(measuredRect?.width || 0);
      const measuredH = Math.round(measuredRect?.height || 0);
      const popW = measuredW > 120
        ? Math.min(measuredW, Math.max(160, vw - pad * 2))
        : Math.min(392, Math.max(160, vw - pad * 2));
      const popH = measuredH > 80
        ? Math.min(measuredH, Math.max(120, vh - pad * 2))
        : Math.min(408, Math.max(120, vh - pad * 2));
      const scope = resolveVisualScopeRect(vw, vh);
      const centeredLeft = scope.left + (scope.width - popW) / 2;
      const centeredTop = scope.top + (scope.height - popH) * 0.48;
      const left = clampNum(centeredLeft, pad, Math.max(pad, vw - popW - pad));
      const top = clampNum(centeredTop, pad, Math.max(pad, vh - popH - pad));
      box.style.left = `${Math.round(left)}px`;
      box.style.top = `${Math.round(top)}px`;
      const actual = typeof box.getBoundingClientRect === 'function' ? box.getBoundingClientRect() : null;
      if (actual && Number.isFinite(actual.left) && Number.isFinite(actual.top) && (actual.width > 0 || actual.height > 0)) {
        const dx = actual.left - left;
        const dy = actual.top - top;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          box.style.left = `${Math.round(left - dx)}px`;
          box.style.top = `${Math.round(top - dy)}px`;
        }
      }
    };

    mountHost.appendChild(backdrop);
    mountHost.appendChild(box);
    positionBox();

    const stopBubble = (ev) => {
      try { ev?.stopPropagation?.(); } catch { }
    };
    const onBackdropClick = (ev) => {
      stopBubble(ev);
      if (closed || pointerStartedInside || Date.now() < suppressOutsideClickUntil || wheelInst?.dragging) return;
      close({ restoreFocus: false });
    };
    const onDocPointerDown = (ev) => { pointerStartedInside = isInside(ev); };
    const onDocPointerUp = () => {
      if (pointerStartedInside) suppressOutsideClickUntil = Date.now() + 260;
      pointerStartedInside = false;
    };
    const onWinBlurResetPointer = () => {
      pointerStartedInside = false;
      suppressOutsideClickUntil = 0;
    };
    const onDocClick = (ev) => {
      if (closed || pointerStartedInside || Date.now() < suppressOutsideClickUntil || wheelInst?.dragging) return;
      if (!isInside(ev)) close({ restoreFocus: false });
    };
    const onDocKeydown = (ev) => {
      if (!ev || ev.isComposing || ev.keyCode === 229 || wheelInst?.isImeKeySuppressed?.(ev)) return;
      if (!closed && ev.key === 'Escape') {
        try { ev.preventDefault?.(); } catch { }
        try { ev.stopPropagation?.(); } catch { }
        close({ restoreFocus: true });
      }
    };
    const doesContainerContainNodeDeep = (container, node) => {
      if (!container || !node) return false;
      if (container === node) return true;
      if (typeof container.contains === 'function' && container.contains(node)) return true;
      let cur = node;
      let hops = 0;
      while (cur && hops < 32) {
        if (cur === container) return true;
        let next = cur.parentElement || cur.parentNode || null;
        if (next === cur) next = null;
        if (!next && cur.host) next = cur.host;
        if (!next && typeof cur.getRootNode === 'function') {
          const rn = cur.getRootNode();
          if (rn && rn !== cur && rn.host) next = rn.host;
        }
        cur = next;
        hops += 1;
      }
      return false;
    };
    const isRelevantScrollEvent = (ev) => {
      if (!ev || ev.type !== 'scroll') return true;
      if (isInside(ev)) return false;
      const scrollTarget = ev.target;
      if (!scrollTarget) return true;
      if (scrollTarget === doc || scrollTarget === doc.documentElement || scrollTarget === doc.body || scrollTarget === win) {
        return true;
      }
      if (triggerEl && doesContainerContainNodeDeep(scrollTarget, triggerEl)) {
        return true;
      }
      if (opts.scopeEl && doesContainerContainNodeDeep(scrollTarget, opts.scopeEl)) {
        return true;
      }
      return false;
    };
    let viewportRafId = 0;
    const cancelViewportRaf = () => {
      if (!viewportRafId) return;
      const cafFn = (win && typeof win.cancelAnimationFrame === 'function')
        ? win.cancelAnimationFrame.bind(win)
        : (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
      if (cafFn) {
        try { cafFn(viewportRafId); } catch { }
      }
      viewportRafId = 0;
    };
    const onViewportChange = (ev) => {
      if (closed) return;
      if (ev && ev.type === 'scroll' && !isRelevantScrollEvent(ev)) return;
      if (triggerEl && triggerEl.isConnected === false) {
        close({ restoreFocus: false });
        return;
      }
      const rafFn = (win && typeof win.requestAnimationFrame === 'function')
        ? win.requestAnimationFrame.bind(win)
        : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (!rafFn) {
        positionBox();
        return;
      }
      if (viewportRafId) return;
      viewportRafId = rafFn(() => {
        viewportRafId = 0;
        if (closed) return;
        if (triggerEl && triggerEl.isConnected === false) {
          close({ restoreFocus: false });
          return;
        }
        positionBox();
      });
    };

    const close = (closeOpts = {}) => {
      if (closed) return;
      closed = true;
      cancelViewportRaf();
      if (activeStandaloneLangWheelClose === close) activeStandaloneLangWheelClose = null;
      try { backdrop.removeEventListener?.('click', onBackdropClick); } catch { }
      try { portalHost?.removeEventListener?.('pointerdown', stopBubble); } catch { }
      try { portalHost?.removeEventListener?.('mousedown', stopBubble); } catch { }
      try { portalHost?.removeEventListener?.('focusin', stopBubble); } catch { }
      try { doc.removeEventListener('pointerdown', onDocPointerDown, true); } catch { }
      try { doc.removeEventListener('pointerup', onDocPointerUp, true); } catch { }
      try { doc.removeEventListener('pointercancel', onDocPointerUp, true); } catch { }
      try { doc.removeEventListener('click', onDocClick); } catch { }
      try { doc.removeEventListener('keydown', onDocKeydown, true); } catch { }
      try { doc.removeEventListener('scroll', onViewportChange, true); } catch { }
      try { win?.removeEventListener?.('resize', onViewportChange); } catch { }
      try { win?.removeEventListener?.('blur', onWinBlurResetPointer); } catch { }
      try { wheelInst?.destroy?.(); } catch { }
      try { backdrop.remove(); } catch { }
      try { box.remove(); } catch { }
      try { portalHost?.remove?.(); } catch { }
      try { opts.onClose?.(closeOpts); } catch { }
      if (closeOpts.restoreFocus !== false && triggerEl && typeof triggerEl.focus === 'function') {
        try { triggerEl.focus({ preventScroll: true }); } catch { try { triggerEl.focus(); } catch { } }
      }
    };

    try { backdrop.addEventListener?.('click', onBackdropClick); } catch { }
    try { portalHost?.addEventListener?.('pointerdown', stopBubble); } catch { }
    try { portalHost?.addEventListener?.('mousedown', stopBubble); } catch { }
    try { portalHost?.addEventListener?.('focusin', stopBubble); } catch { }
    doc.addEventListener('pointerdown', onDocPointerDown, true);
    doc.addEventListener('pointerup', onDocPointerUp, true);
    doc.addEventListener('pointercancel', onDocPointerUp, true);
    doc.addEventListener('click', onDocClick);
    doc.addEventListener('keydown', onDocKeydown, true);
    doc.addEventListener('scroll', onViewportChange, true);
    try { win?.addEventListener?.('resize', onViewportChange); } catch { }
    try { win?.addEventListener?.('blur', onWinBlurResetPointer); } catch { }

    wheelInst = new LanguageBlurWheel(box, {
      doc,
      win,
      currentLang: opts.currentLang || opts.lang || 'zh-CN',
      panelLanguages: opts.panelLanguages,
      t: opts.t,
      title: opts.title,
      onDragCancel: onWinBlurResetPointer,
      onClose: () => close({ restoreFocus: true }),
      onSelect: (code, item) => {
        close({ restoreFocus: true });
        try { opts.onSelect?.(code, item); } catch { }
      }
    });
    positionBox();
    activeStandaloneLangWheelClose = close;
    try { wheelInst.vpEl?.focus?.({ preventScroll: true }); } catch { }
    return { wheel: wheelInst, box, backdrop, portalHost, close };
  }

  const PLAN_MINIMIZED_SCREEN_COORD = -30000;

  function isPlanWindowHiddenOrMinimized(docRef, winRef) {
    try {
      if (docRef && (docRef.hidden === true || docRef.visibilityState === 'hidden')) return true;
      if (winRef) {
        const sx = Number(winRef.screenX);
        const sy = Number(winRef.screenY);
        if ((Number.isFinite(sx) && sx <= PLAN_MINIMIZED_SCREEN_COORD) || (Number.isFinite(sy) && sy <= PLAN_MINIMIZED_SCREEN_COORD)) {
          return true;
        }
        const sl = Number(winRef.screenLeft);
        const st = Number(winRef.screenTop);
        if ((Number.isFinite(sl) && sl <= PLAN_MINIMIZED_SCREEN_COORD) || (Number.isFinite(st) && st <= PLAN_MINIMIZED_SCREEN_COORD)) {
          return true;
        }
      }
    } catch { }
    return false;
  }

  function isPlanBadgeMountedAndVisible(badgeEl, docRef, winRef, skipComputed = false) {
    if (!badgeEl || badgeEl.isConnected === false) return false;
    if (!badgeEl.parentElement && !badgeEl.parentNode) return false;
    let cur = badgeEl;
    let hops = 0;
    while (cur && hops < 24) {
      if (cur.isConnected === false) return false;
      if (cur.hidden === true) return false;
      if (typeof cur.hasAttribute === 'function' && cur.hasAttribute('hidden')) return false;
      if (typeof cur.getAttribute === 'function') {
        const hAttr = cur.getAttribute('hidden');
        if (hAttr !== null && hAttr !== undefined && hAttr !== 'false') return false;
        if (cur.getAttribute('aria-hidden') === 'true') return false;
      }
      if (cur.style && (cur.style.display === 'none' || cur.style.visibility === 'hidden')) return false;
      if (cur.classList && (cur.classList.contains?.('is-hidden') || cur.classList.contains?.('hidden'))) return false;
      if (!skipComputed && typeof winRef?.getComputedStyle === 'function' && cur.nodeType !== 11 && cur !== docRef) {
        try {
          const cs = winRef.getComputedStyle(cur);
          if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
        } catch { }
      }
      if (docRef && (cur === docRef || cur === docRef.body || cur === docRef.documentElement)) break;
      let next = cur.parentElement || cur.parentNode || null;
      if (next === cur) next = null;
      if (!next && cur.host) next = cur.host;
      if (!next && typeof cur.getRootNode === 'function') {
        const rn = cur.getRootNode();
        if (rn && rn !== cur && rn.host) next = rn.host;
      }
      cur = next;
      hops += 1;
    }
    return true;
  }

  function createPriceCapsuleAnimator(opts = {}) {
    const win = opts.win || (typeof window !== 'undefined' ? window : null);
    const doc = opts.doc || (typeof document !== 'undefined' ? document : null);
    let prev = { init: false, fullText: '', valText: '', cnyText: '', num: 0, cnyNum: 0, symbol: '$', raf: 0, popT: 0, deltaT: 0, finishT: 0 };
    const widthCache = new Map();
    let probeEl = null;
    let cachedStyleSig = '';
    let cachedStyleBadge = null;
    let dirty = false;
    let perf = { measureCalls: 0, cacheHits: 0 };

    function isReducedMotion() {
      try {
        return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
      } catch {
        return false;
      }
    }

    function ensureProbe(badgeEl) {
      if (!badgeEl || !doc || !doc.body || typeof doc.createElement !== 'function' || typeof win?.getComputedStyle !== 'function') {
        return null;
      }
      let sig = cachedStyleSig;
      if (!probeEl || cachedStyleBadge !== badgeEl || !sig) {
        const cs = win.getComputedStyle(badgeEl);
        sig = [
          cs.fontFamily || 'inherit',
          cs.fontSize || '11px',
          cs.fontWeight || '600',
          cs.letterSpacing || 'normal',
          cs.paddingLeft || '9px',
          cs.paddingRight || '9px',
          cs.borderLeftWidth || '1.5px',
          cs.borderRightWidth || '1.5px'
        ].join('|');
        if (sig !== cachedStyleSig) {
          widthCache.clear();
          cachedStyleSig = sig;
        }
        cachedStyleBadge = badgeEl;
        if (!probeEl) {
          probeEl = doc.createElement('span');
          probeEl.setAttribute?.('aria-hidden', 'true');
          doc.body.appendChild(probeEl);
        }
        probeEl.style.cssText = [
          'position:fixed',
          'left:-9999px',
          'top:-9999px',
          'visibility:hidden',
          'pointer-events:none',
          'white-space:nowrap',
          `font-family:${cs.fontFamily || 'inherit'}`,
          `font-size:${cs.fontSize || '11px'}`,
          `font-weight:${cs.fontWeight || '600'}`,
          `letter-spacing:${cs.letterSpacing || 'normal'}`,
          'font-variant-numeric:tabular-nums',
          `padding-left:${cs.paddingLeft || '9px'}`,
          `padding-right:${cs.paddingRight || '9px'}`,
          `border-left:${cs.borderLeftWidth || '1.5px'} solid transparent`,
          `border-right:${cs.borderRightWidth || '1.5px'} solid transparent`,
          'box-sizing:border-box'
        ].join(';');
      }
      return { probe: probeEl, sig };
    }

    function markDirty() {
      dirty = true;
      cachedStyleSig = '';
      widthCache.clear();
    }

    function measureWidth(badgeEl, fullText) {
      if (!badgeEl || !doc || !doc.body || typeof doc.createElement !== 'function' || typeof win?.getComputedStyle !== 'function') {
        return null;
      }
      if (isPlanWindowHiddenOrMinimized(doc, win) || !isPlanBadgeMountedAndVisible(badgeEl, doc, win, false)) {
        dirty = true;
        return null;
      }
      try {
        if (dirty) {
          cachedStyleSig = '';
          widthCache.clear();
          dirty = false;
        }
        const info = ensureProbe(badgeEl);
        if (!info) return null;
        const cacheKey = `${info.sig}::${fullText}`;
        if (widthCache.has(cacheKey)) {
          perf.cacheHits += 1;
          return widthCache.get(cacheKey);
        }
        info.probe.textContent = fullText;
        const rect = info.probe.getBoundingClientRect ? info.probe.getBoundingClientRect() : { width: 0 };
        perf.measureCalls += 1;
        const w = Math.ceil(Number(rect.width) || 0);
        const result = w > 24 ? w + 6 : null;
        if (widthCache.size >= 128) widthCache.clear();
        widthCache.set(cacheKey, result);
        return result;
      } catch {
        return null;
      }
    }

    function clearTimers() {
      if (prev.raf && typeof win?.cancelAnimationFrame === 'function') {
        try { win.cancelAnimationFrame(prev.raf); } catch { }
        prev.raf = 0;
      }
      if (prev.popT) { clearTimeout(prev.popT); prev.popT = 0; }
      if (prev.deltaT) { clearTimeout(prev.deltaT); prev.deltaT = 0; }
      if (prev.finishT) { clearTimeout(prev.finishT); prev.finishT = 0; }
    }

    function apply(params) {
      const {
        badgeEl,
        priceValEl,
        priceCnyEl,
        deltaEl,
        symbol,
        num,
        cycle,
        cnyText,
        cnyNum,
        prefs: rawPrefs,
        forceDirect,
        skipAnimation,
        lang
      } = params;

      if (!priceValEl) return { mode: 'none', animated: false };
      const prefs = normalizePlanUiPrefs(rawPrefs);
      const copy = getPlanRedesignCopy(lang);
      clearTimers();

      const isUnset = num === null || num === undefined || !Number.isFinite(Number(num));
      const numericVal = isUnset ? null : Number(num);
      const isFree = !isUnset && numericVal === 0;
      const formattedVal = isUnset
        ? String(symbol || copy.tierUnsetRange)
        : `${symbol}${formatPlainMoneyNumber(numericVal)}${cycle || ''}`;
      const formattedCny = isFree
        ? (cnyText || `· ${copy.freeBadgeSuffix}`)
        : String(cnyText || '');
      const fullText = formattedCny ? `${formattedVal} ${formattedCny}` : formattedVal;

      const hasRichDom = typeof priceValEl.querySelector === 'function' && typeof doc?.createElement === 'function';
      const hasRaf = typeof win?.requestAnimationFrame === 'function';
      const reduced = isReducedMotion();
      const shouldSkipAnim = Boolean(
        forceDirect
        || skipAnimation
        || reduced
        || !hasRichDom
        || !hasRaf
        || !prev.init
        || isUnset
        || fullText === prev.fullText
      );

      const nextCnyNum = Number.isFinite(Number(cnyNum)) ? Number(cnyNum) : (isFree ? 0 : prev.cnyNum);

      if (shouldSkipAnim) {
        priceValEl.textContent = formattedVal;
        if (priceCnyEl) priceCnyEl.textContent = formattedCny;
        if (badgeEl) {
          badgeEl.classList?.remove?.('is-drop', 'is-rise', 'is-neutral', 'is-sweeping', 'is-animating');
          badgeEl.setAttribute?.('data-price-anim-mode', reduced ? 'reduced-motion' : prefs.priceAnim);
          const w = measureWidth(badgeEl, fullText);
          if (w) badgeEl.style.width = `${w}px`;
        }
        prev = {
          ...prev,
          init: !isUnset,
          fullText,
          valText: formattedVal,
          cnyText: formattedCny,
          num: numericVal ?? 0,
          cnyNum: nextCnyNum,
          symbol: String(symbol || '$')
        };
        return { mode: reduced ? 'reduced-motion' : 'direct', animated: false, fullText };
      }

      const oldFullText = prev.fullText || fullText;
      const oldValText = prev.valText || formattedVal;
      const oldNum = Number.isFinite(prev.num) ? prev.num : numericVal;
      const oldCny = Number.isFinite(prev.cnyNum) ? prev.cnyNum : nextCnyNum;
      const diffCny = nextCnyNum - oldCny;
      const dir = diffCny > 0.05 ? 'rise' : (diffCny < -0.05 ? 'drop' : 'neutral');
      const animMode = prefs.priceAnim;
      const durMs = prefs.priceMs;

      prev.fullText = fullText;
      prev.valText = formattedVal;
      prev.cnyText = formattedCny;
      prev.num = numericVal;
      prev.cnyNum = nextCnyNum;
      prev.symbol = String(symbol || '$');

      if (badgeEl) {
        badgeEl.style.setProperty?.('--price-ms', `${durMs}ms`);
        badgeEl.setAttribute?.('data-price-anim-mode', animMode);
        badgeEl.setAttribute?.('data-price-dir', dir);
        const targetW = measureWidth(badgeEl, fullText);
        const oldW = animMode === 'count' ? measureWidth(badgeEl, oldFullText) : null;
        if (targetW) {
          badgeEl.style.width = `${animMode === 'count' && oldW ? Math.max(targetW, oldW) : targetW}px`;
        }
        badgeEl.classList?.remove?.('is-drop', 'is-rise', 'is-neutral', 'is-sweeping');
        try { void badgeEl.offsetWidth; } catch { }
        badgeEl.classList?.add?.(dir === 'drop' ? 'is-drop' : (dir === 'rise' ? 'is-rise' : 'is-neutral'), 'is-sweeping');
        prev.popT = setTimeout(() => {
          badgeEl.classList?.remove?.('is-drop', 'is-rise', 'is-neutral', 'is-sweeping', 'is-animating');
        }, durMs + 140);
      }

      if (deltaEl) {
        deltaEl.classList?.remove?.('is-active', 'is-drop', 'is-rise');
        if (prefs.showDelta && Math.abs(diffCny) >= 0.1) {
          try { void deltaEl.offsetWidth; } catch { }
          deltaEl.textContent = `${diffCny > 0 ? '+¥' : '-¥'}${Math.abs(diffCny).toFixed(1)}`;
          deltaEl.classList?.add?.(diffCny < 0 ? 'is-drop' : 'is-rise', 'is-active');
          prev.deltaT = setTimeout(() => {
            deltaEl.classList?.remove?.('is-active');
          }, 1550);
        }
      }

      if (priceCnyEl) {
        priceCnyEl.textContent = formattedCny;
      }

      if (animMode === 'focus') {
        priceValEl.innerHTML = `<span class="ag-pt-focus-stage"><span class="ag-pt-focus-out">${escapeHtmlText(oldValText)}</span><span class="ag-pt-focus-in">${escapeHtmlText(formattedVal)}</span></span>`;
        prev.finishT = setTimeout(() => {
          priceValEl.textContent = formattedVal;
        }, durMs + 60);
        return { mode: 'focus', animated: true, dir, diffCny, fullText };
      }

      if (animMode === 'count') {
        const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        const step = (now) => {
          const p = Math.min(1, Math.max(0, (now - t0) / durMs));
          const ease = 1 - Math.pow(1 - p, 3);
          const curL = oldNum + (numericVal - oldNum) * ease;
          if (p < 1) {
            const safeVal = Number.isFinite(curL) ? Math.max(0, curL) : 0;
            priceValEl.textContent = (isFree && safeVal < 0.05)
              ? `${symbol}0${cycle || ''}`
              : `${symbol}${formatPlainMoneyNumber(safeVal)}${cycle || ''}`;
            prev.raf = win.requestAnimationFrame(step);
          } else {
            priceValEl.textContent = formattedVal;
            if (badgeEl) {
              const targetW = measureWidth(badgeEl, fullText);
              if (targetW) badgeEl.style.width = `${targetW}px`;
            }
            prev.raf = 0;
          }
        };
        prev.raf = win.requestAnimationFrame(step);
        return { mode: 'count', animated: true, dir, diffCny, fullText };
      }

      priceValEl.innerHTML = '';
      const wrap = doc.createElement('span');
      wrap.className = 'ag-pt-slot-wrap';
      const nextChars = Array.from(formattedVal);
      const oldChars = Array.from(oldValText);
      const totalDigits = nextChars.filter((c) => c >= '0' && c <= '9').length;
      let digitOrder = 0;

      nextChars.forEach((ch, idx) => {
        if (ch >= '0' && ch <= '9') {
          const targetDigit = parseInt(ch, 10);
          const prevDigit = (oldChars[idx] >= '0' && oldChars[idx] <= '9') ? parseInt(oldChars[idx], 10) : (targetDigit + 5) % 10;
          const col = doc.createElement('span');
          col.className = 'ag-pt-slot-col';
          const reel = doc.createElement('span');
          reel.className = 'ag-pt-slot-reel';
          const seq = [prevDigit];
          let cur = prevDigit;
          let guard = 0;
          while (cur !== targetDigit && guard < 10) {
            cur = dir === 'drop' ? (cur + 9) % 10 : (cur + 1) % 10;
            seq.push(cur);
            guard++;
          }
          if (seq.length === 1) seq.push((targetDigit + 1) % 10, targetDigit);
          const delay = Math.max(0, totalDigits - 1 - digitOrder) * 26;
          digitOrder++;

          if (dir === 'drop') {
            const rev = seq.slice().reverse();
            rev.forEach((n) => {
              const s = doc.createElement('span');
              s.textContent = String(n);
              reel.appendChild(s);
            });
            reel.style.transform = `translate3d(0, ${-(rev.length - 1) * 1.35}em, 0)`;
            win.requestAnimationFrame(() => {
              reel.style.transition = `transform ${durMs}ms cubic-bezier(0.22, 1.15, 0.36, 1) ${delay}ms`;
              reel.style.transform = 'translate3d(0, 0, 0)';
            });
          } else {
            seq.forEach((n) => {
              const s = doc.createElement('span');
              s.textContent = String(n);
              reel.appendChild(s);
            });
            reel.style.transform = 'translate3d(0, 0, 0)';
            win.requestAnimationFrame(() => {
              reel.style.transition = `transform ${durMs}ms cubic-bezier(0.22, 1.15, 0.36, 1) ${delay}ms`;
              reel.style.transform = `translate3d(0, ${-(seq.length - 1) * 1.35}em, 0)`;
            });
          }
          col.appendChild(reel);
          wrap.appendChild(col);
        } else {
          const sp = doc.createElement('span');
          sp.textContent = ch;
          if (oldChars[idx] !== ch && ch.trim()) {
            sp.className = dir === 'drop' ? 'ag-pt-sym-down' : 'ag-pt-sym-up';
          }
          wrap.appendChild(sp);
        }
      });
      priceValEl.appendChild(wrap);
      prev.finishT = setTimeout(() => {
        priceValEl.textContent = formattedVal;
      }, durMs + totalDigits * 26 + 80);

      return { mode: 'slot', animated: true, dir, diffCny, fullText };
    }

    function recalibrateWidth(badgeEl) {
      if (!prev.fullText) return false;
      if (isPlanWindowHiddenOrMinimized(doc, win) || !isPlanBadgeMountedAndVisible(badgeEl, doc, win, false)) {
        markDirty();
        return false;
      }
      dirty = false;
      cachedStyleSig = '';
      widthCache.clear();
      const w = measureWidth(badgeEl, prev.fullText);
      if (w && badgeEl.style.width !== `${w}px`) badgeEl.style.width = `${w}px`;
      return true;
    }

    function reset() {
      clearTimers();
      widthCache.clear();
      cachedStyleSig = '';
      cachedStyleBadge = null;
      dirty = false;
      if (probeEl) {
        try { probeEl.remove?.(); } catch { }
        probeEl = null;
      }
      prev = { init: false, fullText: '', valText: '', cnyText: '', num: 0, cnyNum: 0, symbol: '$', raf: 0, popT: 0, deltaT: 0, finishT: 0 };
    }

    return { apply, recalibrateWidth, markDirty, isDirty: () => dirty, reset, getState: () => ({ ...prev, dirty, perf: { ...perf } }) };
  }

  function createPlanPageRedesignController(deps = {}) {
    const win = deps.win || (typeof window !== 'undefined' ? window : null);
    const doc = deps.doc || (typeof document !== 'undefined' ? document : null);
    const getShadowRoots = deps.getShadowRoots || (() => []);
    const getEl = deps.getEl || ((id) => doc?.getElementById?.(id) || null);
    const getCore = deps.getCore || (() => globalRoot.__AGContextMeterCore || null);
    const getLang = deps.getLang || (() => 'zh-CN');
    const getTheme = deps.getTheme || (() => 'dark');
    const getPlanStatus = deps.getPlanStatus || (() => null);
    const onSelectAccountRegion = deps.onSelectAccountRegion || (() => { });
    const onSelectBillingCountry = deps.onSelectBillingCountry || (() => { });
    const onClearBillingCountry = deps.onClearBillingCountry || (() => { });
    const onSelectBillingCurrency = deps.onSelectBillingCurrency || (() => { });
    const onSelectTier = deps.onSelectTier || (() => { });
    const onSaveInlineCustomAmount = deps.onSaveInlineCustomAmount || (() => { });
    const onPrefsChange = deps.onPrefsChange || (() => { });
    const closePlanDropdowns = deps.closePlanDropdowns || (() => { });

    let prefs = normalizePlanUiPrefs(deps.initialPrefs);
    latestPlanUiPrefs = { ...prefs };
    let activeWheel = null;
    let activeWheelTarget = null;
    let activeWheelContainer = null;
    let wheelPointerStartedInside = false;
    let wheelSuppressClickUntil = 0;
    let returnFocusEl = null;
    let lastVisualTier = '';
    let lastMultText = '';
    let inlineEditActive = false;
    let inlineInputEl = null;
    let docEventsBound = false;
    let winEventsBound = false;
    let docPointerDownHandler = null;
    let docPointerUpHandler = null;
    let docClickHandler = null;
    let docKeydownHandler = null;
    let docVisChangeHandler = null;
    let winResizeHandler = null;
    let winBlurHandler = null;
    let winFocusHandler = null;
    let winResizeRaf = 0;
    let tierBumpTimer = 0;
    let destroyed = false;
    const priceAnimator = createPriceCapsuleAnimator({ win, doc });

    function cancelWinResizeRaf() {
      if (!winResizeRaf) return;
      const cafFn = (win && typeof win.cancelAnimationFrame === 'function')
        ? win.cancelAnimationFrame.bind(win)
        : (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
      if (cafFn) { try { cafFn(winResizeRaf); } catch { } }
      winResizeRaf = 0;
    }

    function schedulePriceBadgeRecalibrate() {
      if (destroyed) return;
      const badgeEl = getEl('plan-summary-price-badge');
      if (isPlanWindowHiddenOrMinimized(doc, win) || !isPlanBadgeMountedAndVisible(badgeEl, doc, win, true)) {
        cancelWinResizeRaf();
        priceAnimator.markDirty();
        return;
      }
      if (winResizeRaf) return;
      const rafFn = (win && typeof win.requestAnimationFrame === 'function')
        ? win.requestAnimationFrame.bind(win)
        : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
      if (rafFn) {
        winResizeRaf = rafFn(() => {
          winResizeRaf = 0;
          if (destroyed) return;
          const liveBadge = getEl('plan-summary-price-badge');
          if (isPlanWindowHiddenOrMinimized(doc, win) || !isPlanBadgeMountedAndVisible(liveBadge, doc, win, false)) {
            priceAnimator.markDirty();
            return;
          }
          priceAnimator.recalibrateWidth(liveBadge);
        });
      } else {
        if (isPlanWindowHiddenOrMinimized(doc, win) || !isPlanBadgeMountedAndVisible(badgeEl, doc, win, false)) {
          priceAnimator.markDirty();
          return;
        }
        priceAnimator.recalibrateWidth(badgeEl);
      }
    }

    function notifyPlanMaterialChange(meta) {
      latestPlanUiPrefs = { ...prefs };
      try {
        if (win && typeof win.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          win.dispatchEvent(new CustomEvent('ag-plan-material-change', {
            detail: { prefs: { ...prefs }, meta: meta || null }
          }));
        }
      } catch { }
    }

    function isPathInsideWheel(e) {
      const path = typeof e?.composedPath === 'function' ? e.composedPath() : [e?.target];
      const ownWraps = [
        getEl('direct-country-wrap'),
        getEl('direct-region-wrap'),
        getEl('direct-currency-wrap')
      ].filter(Boolean);
      const ownTriggers = [
        returnFocusEl,
        getEl('direct-country-trigger'),
        getEl('direct-region-trigger'),
        getEl('direct-currency-trigger')
      ].filter(Boolean);
      const ownCardEl = activeWheel?.cardEl || null;
      for (const n of path) {
        if (!n) continue;
        if (activeWheelContainer && (n === activeWheelContainer || (typeof activeWheelContainer.contains === 'function' && activeWheelContainer.contains(n)))) {
          return true;
        }
        if (ownCardEl && (n === ownCardEl || (typeof ownCardEl.contains === 'function' && ownCardEl.contains(n)))) {
          return true;
        }
        if (ownWraps.includes(n) || ownTriggers.includes(n)) {
          return true;
        }
        if (!activeWheelContainer) {
          if (n.classList && (
            n.classList.contains('ag-pw-card')
            || n.classList.contains('ag-plan-wheel-floating')
            || n.classList.contains('ag-dropdown-trigger')
          )) {
            return true;
          }
          if (typeof n.hasAttribute === 'function' && n.hasAttribute('data-plan-wheel-overlay')) return true;
          if (n.id && (n.id === 'direct-country-wrap' || n.id === 'direct-region-wrap' || n.id === 'direct-currency-wrap')) return true;
        }
      }
      return false;
    }

    function isWheelPointerActive() {
      return Boolean(activeWheel && (wheelPointerStartedInside || Date.now() < wheelSuppressClickUntil || activeWheel.dragging));
    }

    function isRichDom() {
      const card = getEl('plan-detail-card');
      return Boolean(
        doc
        && typeof doc.createElement === 'function'
        && card
        && typeof card.querySelector === 'function'
      );
    }

    function ensureAllStylesInjected() {
      if (!doc || typeof doc.createElement !== 'function') return;
      const roots = getShadowRoots();
      for (const r of roots) {
        ensurePlanRedesignStyles(r, doc);
      }
      if (doc.head) ensurePlanRedesignStyles(doc.head, doc);
    }

    function setPrefs(nextPrefs, opts = {}) {
      prefs = normalizePlanUiPrefs({ ...prefs, ...(nextPrefs || {}) });
      latestPlanUiPrefs = { ...prefs };
      if (activeWheel) {
        activeWheel.prefs = { ...prefs };
      }
      const meta = syncTierMaterialDom(getPlanStatus(), { triggerGlint: false });
      syncAppearancePrefsControls();
      notifyPlanMaterialChange(meta);
      if (opts.persist !== false) {
        try { onPrefsChange({ ...prefs }); } catch { }
      }
      return { ...prefs };
    }

    function getPrefs() {
      return { ...prefs };
    }

    function cancelInlinePriceEdit() {
      const priceEl = getEl('p-det-price');
      if (inlineInputEl) {
        try { inlineInputEl.remove?.(); } catch { }
        inlineInputEl = null;
      }
      if (priceEl && typeof priceEl.querySelector === 'function') {
        const leftover = priceEl.querySelector('input');
        if (leftover) {
          try { leftover.remove(); } catch { priceEl.innerHTML = ''; }
        }
      }
      const wasActive = inlineEditActive;
      inlineEditActive = false;
      return wasActive;
    }

    function beginInlinePriceEdit() {
      const ps = getPlanStatus() || {};
      if (ps.priceMode !== 'custom') return false;
      const priceEl = getEl('p-det-price');
      if (!priceEl || !doc || typeof doc.createElement !== 'function') return false;
      if (inlineEditActive || priceEl.querySelector?.('input')) return false;

      const curAmount = (ps.actualPricePaid !== null && ps.actualPricePaid !== undefined && Number.isFinite(Number(ps.actualPricePaid)))
        ? Number(ps.actualPricePaid)
        : 0;
      const inp = doc.createElement('input');
      inp.type = 'number';
      inp.step = '0.01';
      inp.min = '0';
      inp.className = 'ag-plan-price-inline-input';
      inp.setAttribute('data-plan-inline-price-input', 'true');
      inp.value = String(curAmount);
      priceEl.innerHTML = '';
      priceEl.appendChild(inp);
      inlineEditActive = true;
      inlineInputEl = inp;

      try { inp.focus?.(); inp.select?.(); } catch { }

      let settled = false;
      const commit = () => {
        if (settled || !inlineEditActive) return;
        settled = true;
        const raw = String(inp.value ?? '').trim();
        const sanitized = sanitizeMoneyAmount(raw);
        cancelInlinePriceEdit();
        if (sanitized !== null) {
          onSaveInlineCustomAmount(sanitized);
        } else {
          syncPlanRedesignUi(getPlanStatus(), { skipPriceAnimation: true });
        }
      };

      const abort = () => {
        if (settled) return;
        settled = true;
        cancelInlinePriceEdit();
        syncPlanRedesignUi(getPlanStatus(), { skipPriceAnimation: true });
      };

      inp.addEventListener('blur', commit);
      const inlineImeGuard = createImeCompositionGuard();
      inlineImeGuard.bindInput(inp);
      inp.addEventListener('keydown', (e) => {
        if (!e || e.isComposing || e.keyCode === 229) return;
        if (inlineImeGuard.isPostCompositionKeySuppressed(e)) {
          e.stopPropagation?.();
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault?.();
          commit();
        } else if (e.key === 'Escape') {
          e.preventDefault?.();
          abort();
        }
      });
      return true;
    }

    function triggerMetalGlint() {
      const ids = ['plan-summary-tier-badge', 'plan-detail-tier-badge', 'plan-mult-tier-badge'];
      for (const id of ids) {
        const el = getEl(id);
        if (!el || !el.classList) continue;
        el.classList.remove('is-glint');
        try { void el.offsetWidth; } catch { }
        el.classList.add('is-glint');
      }
    }

    function syncTierMaterialDom(ps, opts = {}) {
      ensureAllStylesInjected();
      const core = getCore();
      const lang = getLang();
      const copy = getPlanRedesignCopy(lang);
      const meta = resolveVisualTierMeta(ps, core);

      const targets = [
        getEl('plan-summary-bar'),
        getEl('plan-detail-card'),
        getEl('plan-summary-price-badge'),
        getEl('plan-multiplier-bar'),
        activeWheelContainer
      ].filter(Boolean);

      const theme = getTheme() === 'light' ? 'light' : 'dark';
      for (const node of targets) {
        node.setAttribute?.('data-tier', meta.visualTier);
        node.setAttribute?.('data-plan-spec', meta.specKey);
        node.setAttribute?.('data-platinum-preset', prefs.platinumPreset);
        node.setAttribute?.('data-gold-preset', prefs.goldPreset);
        if (node === activeWheelContainer) {
          node.setAttribute?.('data-theme', theme);
        }
      }

      const badgeIds = ['plan-summary-tier-badge', 'plan-detail-tier-badge', 'plan-mult-tier-badge'];
      for (const id of badgeIds) {
        const b = getEl(id);
        if (b) {
          b.textContent = meta.badgeLabel;
          b.setAttribute?.('data-tier-badge', meta.visualTier);
        }
      }

      const multLbl = getEl('plan-mult-label');
      if (multLbl) multLbl.textContent = copy.multiplierLabel;
      const multValEl = getEl('plan-mult-val');
      if (multValEl) {
        const nextMult = meta.isUnsplitUltra ? copy.multiplierUnset : meta.multLabel;
        const changed = Boolean(lastMultText && lastMultText !== nextMult);
        multValEl.textContent = nextMult;
        lastMultText = nextMult;
        if (changed && multValEl.classList) {
          multValEl.classList.remove('is-bump');
          try { void multValEl.offsetWidth; } catch { }
          multValEl.classList.add('is-bump');
          if (tierBumpTimer) {
            clearTimeout(tierBumpTimer);
            tierBumpTimer = 0;
          }
          tierBumpTimer = setTimeout(() => {
            tierBumpTimer = 0;
            if (destroyed) return;
            multValEl.classList?.remove?.('is-bump');
          }, 260);
        }
      }

      if (opts.triggerGlint !== false && lastVisualTier && lastVisualTier !== meta.specKey) {
        triggerMetalGlint();
      }
      lastVisualTier = meta.specKey;
      notifyPlanMaterialChange(meta);
      return meta;
    }

    function syncTriggerFlagSlot(triggerId, regionCode) {
      if (!isRichDom()) return;
      const trigger = getEl(triggerId);
      if (!trigger || typeof trigger.querySelector !== 'function') return;
      let slot = trigger.querySelector('.ag-plan-flag-slot');
      if (!slot && doc && typeof doc.createElement === 'function') {
        slot = doc.createElement('span');
        slot.className = 'ag-plan-flag-slot';
        trigger.insertBefore?.(slot, trigger.firstChild || null);
      }
      if (slot) {
        slot.innerHTML = renderRegionFlagSvg(regionCode || 'AUTO', 16);
      }
    }

    let __agActiveAvatarHatSeq = 0;
  function buildActiveAvatarHatSvgHtml(prefix) {
    __agActiveAvatarHatSeq += 1;
    const uid = `${prefix || 'avh'}-${__agActiveAvatarHatSeq}`;
    return `<svg class="ag-active-avatar-hat-svg" viewBox="-26 -26 52 52" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">`
      + `<defs>`
      + `<linearGradient id="${uid}-r" x1="-2" y1="-24" x2="21" y2="0" gradientUnits="userSpaceOnUse">`
      + `<stop offset="0%" stop-color="#FF5464"/><stop offset="48%" stop-color="#E52234"/><stop offset="100%" stop-color="#B91C1C"/>`
      + `</linearGradient>`
      + `<linearGradient id="${uid}-b" x1="-4" y1="-20" x2="18" y2="-6" gradientUnits="userSpaceOnUse">`
      + `<stop offset="0%" stop-color="#FFFFFF"/><stop offset="68%" stop-color="#F8FAFC"/><stop offset="100%" stop-color="#E2E8F0"/>`
      + `</linearGradient>`
      + `<radialGradient id="${uid}-p" cx="36%" cy="34%" r="68%">`
      + `<stop offset="0%" stop-color="#FFFFFF"/><stop offset="65%" stop-color="#F1F5F9"/><stop offset="100%" stop-color="#CBD5E1"/>`
      + `</radialGradient>`
      + `</defs>`
      + `<path class="sa-xmas-hat-body" d="M -3.14 -17.83 C 0.5 -24.6, 11.4 -26.2, 18.2 -20.8 C 22.8 -17.1, 23.4 -9.2, 21.85 -1.15 L 19.55 -1.45 C 19.85 -4.4, 18.6 -6.4, 16.54 -7.36 A 18.1 18.1 0 0 0 -3.14 -17.83 Z" fill="url(#${uid}-r)" stroke="#991B1B" stroke-width="0.38" stroke-linejoin="round"/>`
      + `<path d="M 1.2 -21.4 C 6.8 -24.0, 13.4 -22.9, 17.2 -18.8" stroke="rgba(255,255,255,0.36)" stroke-width="1.15" stroke-linecap="round"/>`
      + `<path d="M 14.8 -13.6 C 18.0 -11.4, 19.8 -8.2, 20.2 -4.5" stroke="rgba(127,29,29,0.34)" stroke-width="0.9" stroke-linecap="round"/>`
      + `<path class="sa-xmas-hat-brim" d="M -4.48 -19.39 A 19.9 19.9 0 0 1 18.58 -7.13 A 1.85 1.85 0 0 1 15.12 -5.81 A 16.2 16.2 0 0 0 -3.64 -15.79 A 1.85 1.85 0 0 1 -4.48 -19.39 Z" fill="url(#${uid}-b)" stroke="rgba(148,163,184,0.44)" stroke-width="0.45" stroke-linejoin="round"/>`
      + `<circle class="sa-xmas-hat-pom" cx="20.85" cy="-0.45" r="2.45" fill="url(#${uid}-p)" stroke="rgba(148,163,184,0.48)" stroke-width="0.45"/>`
      + `</svg>`;
  }
  function syncActiveAvatarHatNode(doc, ringEl, shouldWear, prefix) {
    if (!ringEl || !doc || typeof doc.createElement !== 'function') return null;
    let hatEl = ringEl.querySelector ? ringEl.querySelector('[data-ag-active-avatar-hat="true"]') : null;
    if (!shouldWear) {
      if (hatEl) hatEl.hidden = true;
      return null;
    }
    if (!hatEl) {
      hatEl = doc.createElement('span');
      hatEl.className = 'ag-active-avatar-hat sa-xmas-hat';
      hatEl.setAttribute('data-ag-active-avatar-hat', 'true');
      hatEl.setAttribute('aria-hidden', 'true');
      hatEl.innerHTML = buildActiveAvatarHatSvgHtml(prefix);
      ringEl.appendChild(hatEl);
    }
    hatEl.hidden = false;
    return hatEl;
  }

    function syncPlanRedesignUi(ps, opts = {}) {
      if (!ps) return;
      const core = getCore();
      const lang = getLang();
      const copy = getPlanRedesignCopy(lang);
      const meta = syncTierMaterialDom(ps, { triggerGlint: opts.triggerGlint });

      const accVal = ps.accountRegion || ps.country || '';
      const subVal = ps.subscriptionCountry || ps.subscriptionRegion || ps.region || '';
      const curVal = ps.subscriptionCurrency || ps.currency || 'USD';

      const crossEl = getEl('plan-cross-region-pill');
      if (crossEl) {
        const isCross = isCrossRegionState(accVal, subVal);
        crossEl.textContent = copy.crossRegionBadge;
        crossEl.classList?.toggle?.('is-hidden', !isCross);
        crossEl.style.display = isCross ? 'inline-flex' : 'none';
      }

      const indepEl = getEl('plan-indep-currency-pill');
      if (indepEl) {
        const isIndep = isIndependentCurrencyState(subVal, curVal, core);
        indepEl.textContent = copy.indepCurrencyBadge;
        indepEl.classList?.toggle?.('is-hidden', !isIndep);
        indepEl.style.display = isIndep ? 'inline-flex' : 'none';
      }

      if (isRichDom()) {
        const accReg = findCatalogRegion(accVal) || PLAN_REGION_CATALOG[0];
        const subReg = findCatalogRegion(subVal) || PLAN_REGION_CATALOG[0];
        const curReg = findCatalogByCurrency(curVal);
        syncTriggerFlagSlot('direct-country-trigger', accReg.code);
        syncTriggerFlagSlot('direct-region-trigger', subReg.code);
        syncTriggerFlagSlot('direct-currency-trigger', curReg.code);

        if (typeof win?.getComputedStyle === 'function') {
          for (const lblId of ['direct-country-label', 'direct-region-label', 'direct-currency-label']) {
            const lbl = getEl(lblId);
            if (lbl && lbl.textContent) {
              const cleaned = stripEmojiFlags(lbl.textContent);
              if (cleaned && cleaned !== lbl.textContent) lbl.textContent = cleaned;
            }
          }
        }
      }

      const accDd = getEl('p-det-account');
      if (accDd && isRichDom() && typeof doc?.createElement === 'function' && typeof win?.getComputedStyle === 'function') {
        const emailText = ps.email || accDd.textContent || '—';
        const tierStr = `${ps.planTierKey || ''} ${ps.tierSpecKey || ''} ${ps.tierName || ''} ${ps.tierId || ''}`.toLowerCase();
        const isPaidPlanAvatar = /ultra|pro|plus|team|enterprise|payg/.test(tierStr);
        if (!accDd.querySelector?.('.ag-plan-account-chip')) {
          accDd.innerHTML = '';
          const chip = doc.createElement('span');
          chip.className = 'ag-plan-account-chip';
          const ring = doc.createElement('span');
          ring.className = `ag-plan-avatar-ring${isPaidPlanAvatar ? ' is-paid-ring' : ''}`;
          ring.setAttribute('data-paid-ring', isPaidPlanAvatar ? 'true' : 'false');
          const coreDot = doc.createElement('span');
          coreDot.className = 'ag-plan-avatar-core';
          coreDot.textContent = (String(emailText).trim()[0] || 'A').toUpperCase();
          ring.appendChild(coreDot);
          const txt = doc.createElement('span');
          txt.className = 'ag-plan-account-email';
          txt.textContent = emailText;
          const isPlanActiveAcc = Boolean(emailText && emailText !== '—' && ps.isActive !== false);
          syncActiveAvatarHatNode(doc, ring, isPlanActiveAcc, 'plan');
          chip.appendChild(ring);
          chip.appendChild(txt);
          accDd.appendChild(chip);
        } else {
          const ringEl = accDd.querySelector('.ag-plan-avatar-ring');
          if (ringEl) {
            ringEl.classList?.toggle?.('is-paid-ring', isPaidPlanAvatar);
            ringEl.setAttribute?.('data-paid-ring', isPaidPlanAvatar ? 'true' : 'false');
            const isPlanActiveAcc = Boolean(emailText && emailText !== '—' && ps.isActive !== false);
            syncActiveAvatarHatNode(doc, ringEl, isPlanActiveAcc, 'plan');
          }
          const emailSpan = accDd.querySelector('.ag-plan-account-email');
          if (emailSpan) emailSpan.textContent = emailText;
          const coreDot = accDd.querySelector('.ag-plan-avatar-core');
          if (coreDot) coreDot.textContent = (String(emailText).trim()[0] || 'A').toUpperCase();
        }
      }

      const priceEl = getEl('p-det-price');
      if (priceEl && !inlineEditActive) {
        const editable = ps.priceMode === 'custom';
        priceEl.classList?.toggle?.('is-editable', editable);
        if (editable) {
          priceEl.title = copy.priceInlineEditTip;
          priceEl.setAttribute?.('tabindex', '0');
          priceEl.setAttribute?.('role', 'button');
        } else {
          priceEl.removeAttribute?.('title');
          priceEl.removeAttribute?.('tabindex');
          priceEl.removeAttribute?.('role');
        }
      }

      if (activeWheel) {
        activeWheel.refreshPillForPlanChange();
      }

      syncAppearancePrefsControls();
      if (priceAnimator.isDirty() && !isPlanWindowHiddenOrMinimized(doc, win)) {
        const badgeEl = getEl('plan-summary-price-badge');
        if (isPlanBadgeMountedAndVisible(badgeEl, doc, win, true)) {
          schedulePriceBadgeRecalibrate();
        }
      }
      return meta;
    }

    function animatePriceBadge(params) {
      const badgeEl = getEl('plan-summary-price-badge');
      const priceValEl = getEl('plan-summary-price-val');
      const priceCnyEl = getEl('plan-summary-price-cny');
      const deltaEl = getEl('plan-summary-price-delta');
      return priceAnimator.apply({
        ...params,
        badgeEl,
        priceValEl,
        priceCnyEl,
        deltaEl,
        prefs,
        lang: getLang()
      });
    }

    function closeWheel(opts = {}) {
      const prevFocus = returnFocusEl;
      wheelPointerStartedInside = false;
      wheelSuppressClickUntil = 0;
      if (activeWheel) {
        activeWheel.destroy();
        activeWheel = null;
      }
      activeWheelTarget = null;
      if (activeWheelContainer) {
        try { activeWheelContainer.remove(); } catch { }
        activeWheelContainer = null;
      }
      for (const [wrapId, trigId] of [
        ['direct-country-wrap', 'direct-country-trigger'],
        ['direct-region-wrap', 'direct-region-trigger'],
        ['direct-currency-wrap', 'direct-currency-trigger']
      ]) {
        const w = getEl(wrapId);
        const tr = getEl(trigId);
        w?.classList?.remove?.('is-open');
        tr?.setAttribute?.('aria-expanded', 'false');
      }
      if (opts.restoreFocus !== false && prevFocus && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus({ preventScroll: true }); } catch { try { prevFocus.focus(); } catch { } }
      }
      returnFocusEl = null;
    }

    function openWheel(target, triggerEl) {
      if (!doc || typeof doc.createElement !== 'function') return null;
      try { closePlanDropdowns(); } catch { }
      if (activeWheel && activeWheelTarget === target) {
        closeWheel({ restoreFocus: true });
        return null;
      }
      closeWheel({ restoreFocus: false });

      ensureAllStylesInjected();
      const ps = getPlanStatus() || {};
      const lang = getLang();
      const core = getCore();
      const meta = resolveVisualTierMeta(ps, core);
      const theme = getTheme() === 'light' ? 'light' : 'dark';

      const trigId = target === 'account'
        ? 'direct-country-trigger'
        : (target === 'country' ? 'direct-region-trigger' : 'direct-currency-trigger');
      const wrapId = target === 'account'
        ? 'direct-country-wrap'
        : (target === 'country' ? 'direct-region-wrap' : 'direct-currency-wrap');
      const trig = triggerEl || getEl(trigId);
      const wrap = getEl(wrapId);
      returnFocusEl = trig || null;
      activeWheelTarget = target;

      if (wrap) wrap.classList?.add?.('is-open');
      if (trig) trig.setAttribute?.('aria-expanded', 'true');

      const box = doc.createElement('div');
      box.className = 'ag-plan-wheel-floating';
      box.setAttribute('data-plan-wheel-overlay', target);
      box.setAttribute('data-tier', meta.visualTier);
      box.setAttribute('data-platinum-preset', prefs.platinumPreset);
      box.setAttribute('data-gold-preset', prefs.goldPreset);
      box.setAttribute('data-theme', theme);

      const rect = (trig && typeof trig.getBoundingClientRect === 'function')
        ? trig.getBoundingClientRect()
        : { left: 24, bottom: 120, top: 80 };
      const vw = Number(win?.innerWidth) || 1280;
      const vh = Number(win?.innerHeight) || 800;
      const popW = Math.min(376, vw - 24);
      const popH = 446;
      const left = clampNum(rect.left, 12, Math.max(12, vw - popW - 12));
      const topBelow = rect.bottom + 6;
      const topAbove = rect.top - popH - 6;
      const top = (topBelow + popH <= vh - 12)
        ? Math.max(12, topBelow)
        : (topAbove >= 12 ? topAbove : clampNum(topBelow, 12, Math.max(12, vh - popH - 12)));
      box.style.left = `${Math.round(left)}px`;
      box.style.top = `${Math.round(top)}px`;

      const rootNode = (trig && typeof trig.getRootNode === 'function') ? trig.getRootNode() : null;
      const mountHost = (rootNode && rootNode !== doc && typeof rootNode.appendChild === 'function')
        ? rootNode
        : (doc.body || doc.documentElement);
      if (mountHost && typeof mountHost.appendChild === 'function') {
        ensurePlanRedesignStyles(mountHost === doc.body ? doc.head : mountHost, doc);
        mountHost.appendChild(box);
      }
      activeWheelContainer = box;

      const initCode = (() => {
        if (target === 'account') {
          const found = findCatalogRegion(ps.accountRegion || ps.country || '');
          return found ? found.code : 'AUTO';
        }
        if (target === 'country') {
          const found = findCatalogRegion(ps.subscriptionCountry || ps.subscriptionRegion || ps.region || '');
          return found ? found.code : 'AUTO';
        }
        const cur = String(ps.subscriptionCurrency || ps.currency || 'USD').toUpperCase();
        return cur === 'NTD' ? 'TWD' : cur;
      })();

      activeWheel = new PlanBlurWheel(box, {
        doc,
        win,
        target,
        lang,
        prefs,
        core,
        initialCode: initCode,
        getPlanContext: () => {
          const curPs = getPlanStatus() || {};
          const curMeta = resolveVisualTierMeta(curPs, core);
          return {
            specKey: curMeta.specKey,
            billingCountry: curPs.subscriptionCountry || curPs.subscriptionRegion || curPs.region || '',
            billingCurrency: curPs.subscriptionCurrency || curPs.currency || 'USD'
          };
        },
        onClose: () => closeWheel({ restoreFocus: true }),
        onDragCancel: () => {
          wheelPointerStartedInside = false;
          wheelSuppressClickUntil = 0;
        },
        onConfirm: (item) => {
          cancelInlinePriceEdit();
          if (target === 'account') {
            const activeLang = getLang();
            const localizedName = getLocalizedRegionName(item, activeLang);
            const val = item.code === 'AUTO'
              ? '\u672a\u77e5'
              : (localizedName ? `${item.code} ${localizedName}` : item.code);
            closeWheel({ restoreFocus: true });
            onSelectAccountRegion(val, item);
            return;
          }
          if (target === 'country') {
            closeWheel({ restoreFocus: true });
            if (item.code === 'AUTO') {
              onClearBillingCountry();
            } else {
              onSelectBillingCountry(item);
            }
            return;
          }
          closeWheel({ restoreFocus: true });
          onSelectBillingCurrency(item.curCode, item);
        }
      });

      try {
        activeWheel.vpEl?.focus?.({ preventScroll: true });
      } catch {
        try { activeWheel.vpEl?.focus?.(); } catch { }
      }
      return activeWheel;
    }

    function setTier(tierId, opts = {}) {
      cancelInlinePriceEdit();
      closePlanDropdowns();
      onSelectTier(tierId, opts);
      const updatedPs = getPlanStatus();
      syncPlanRedesignUi(updatedPs, { triggerGlint: true });
      return resolveVisualTierMeta(updatedPs, getCore());
    }

    function syncAppearancePrefsControls() {
      const lang = getLang();
      const copy = getPlanRedesignCopy(lang);
      const titleEl = getEl('plan-prefs-title');
      if (titleEl) titleEl.textContent = copy.appearanceTitle;
      const animLbl = getEl('plan-prefs-anim-label');
      if (animLbl) animLbl.textContent = copy.animLabel;
      const platLbl = getEl('plan-prefs-platinum-label');
      if (platLbl) platLbl.textContent = copy.platinumLabel;
      const goldLbl = getEl('plan-prefs-gold-label');
      if (goldLbl) goldLbl.textContent = copy.goldLabel;
      const deltaLbl = getEl('plan-prefs-delta-label');
      if (deltaLbl) deltaLbl.textContent = copy.deltaLabel;

      const labelMap = {
        'btn-plan-anim-slot': copy.animSlot,
        'btn-plan-anim-focus': copy.animFocus,
        'btn-plan-anim-count': copy.animCount,
        'btn-plan-plat-warm18k': copy.platinumWarm18k,
        'btn-plan-plat-pt950': copy.platinumPt950,
        'btn-plan-plat-champagnePt': copy.platinumChampagne,
        'btn-plan-gold-rose': copy.goldRose,
        'btn-plan-gold-champagne': copy.goldChampagne,
        'btn-plan-gold-neon': copy.goldNeon
      };
      for (const [id, text] of Object.entries(labelMap)) {
        const b = getEl(id);
        if (b) b.textContent = text;
      }

      for (const mode of VALID_PRICE_ANIMS) {
        const b = getEl(`btn-plan-anim-${mode}`);
        if (b) {
          b.classList?.toggle?.('active', prefs.priceAnim === mode);
          b.setAttribute?.('aria-pressed', prefs.priceAnim === mode ? 'true' : 'false');
        }
      }
      for (const p of VALID_PLATINUM_PRESETS) {
        const b = getEl(`btn-plan-plat-${p}`);
        if (b) {
          b.classList?.toggle?.('active', prefs.platinumPreset === p);
          b.setAttribute?.('aria-pressed', prefs.platinumPreset === p ? 'true' : 'false');
        }
      }
      for (const g of VALID_GOLD_PRESETS) {
        const b = getEl(`btn-plan-gold-${g}`);
        if (b) {
          b.classList?.toggle?.('active', prefs.goldPreset === g);
          b.setAttribute?.('aria-pressed', prefs.goldPreset === g ? 'true' : 'false');
        }
      }
      const chkDelta = getEl('chk-plan-price-delta');
      if (chkDelta) chkDelta.checked = Boolean(prefs.showDelta);
    }

    function bindDomEvents() {
      const priceEl = getEl('p-det-price');
      if (priceEl && !priceEl._agInlineEditBound) {
        priceEl._agInlineEditBound = true;
        priceEl.addEventListener('click', (e) => {
          const ps = getPlanStatus() || {};
          if (ps.priceMode !== 'custom') return;
          e?.stopPropagation?.();
          beginInlinePriceEdit();
        });
        priceEl.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          const ps = getPlanStatus() || {};
          if (ps.priceMode !== 'custom') return;
          e.preventDefault?.();
          e?.stopPropagation?.();
          beginInlinePriceEdit();
        });
      }

      const canUseRichWheel = isRichDom() && typeof win?.getComputedStyle === 'function';
      const wheelSpecs = [
        ['direct-country-wrap', 'direct-country-trigger', 'account'],
        ['direct-region-wrap', 'direct-region-trigger', 'country'],
        ['direct-currency-wrap', 'direct-currency-trigger', 'currency']
      ];
      for (const [wrapId, trigId, target] of wheelSpecs) {
        const wrap = getEl(wrapId);
        const trig = getEl(trigId);
        if (!canUseRichWheel) continue;
        if (wrap) {
          wrap.classList?.add?.('ag-plan-wheel-enhanced');
        }
        if (trig && !trig._agWheelBound) {
          trig._agWheelBound = true;
          trig.addEventListener('click', (e) => {
            e?.stopPropagation?.();
            openWheel(target, trig);
          });
          trig.addEventListener('keydown', (e) => {
            if (!e || e.isComposing || e.keyCode === 229 || activeWheel?.isImeKeySuppressed?.(e)) return;
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault?.();
              openWheel(target, trig);
            } else if (e.key === 'Escape' && activeWheel) {
              e.preventDefault?.();
              e.stopPropagation?.();
              closeWheel({ restoreFocus: true });
            }
          });
        }
      }

      for (const mode of VALID_PRICE_ANIMS) {
        const b = getEl(`btn-plan-anim-${mode}`);
        if (b && !b._agPrefBound) {
          b._agPrefBound = true;
          b.addEventListener('click', () => setPrefs({ priceAnim: mode }, { persist: true }));
        }
      }
      for (const p of VALID_PLATINUM_PRESETS) {
        const b = getEl(`btn-plan-plat-${p}`);
        if (b && !b._agPrefBound) {
          b._agPrefBound = true;
          b.addEventListener('click', () => setPrefs({ platinumPreset: p }, { persist: true }));
        }
      }
      for (const g of VALID_GOLD_PRESETS) {
        const b = getEl(`btn-plan-gold-${g}`);
        if (b && !b._agPrefBound) {
          b._agPrefBound = true;
          b.addEventListener('click', () => setPrefs({ goldPreset: g }, { persist: true }));
        }
      }
      const chkDelta = getEl('chk-plan-price-delta');
      if (chkDelta && !chkDelta._agPrefBound) {
        chkDelta._agPrefBound = true;
        chkDelta.addEventListener('change', (e) => {
          setPrefs({ showDelta: Boolean(e.target?.checked) }, { persist: true });
        });
      }

      if (doc && typeof doc.addEventListener === 'function' && !docEventsBound) {
        docEventsBound = true;
        docPointerDownHandler = (e) => {
          if (!activeWheel) {
            wheelPointerStartedInside = false;
            return;
          }
          wheelPointerStartedInside = isPathInsideWheel(e);
        };
        docPointerUpHandler = () => {
          if (wheelPointerStartedInside) {
            wheelSuppressClickUntil = Date.now() + 280;
          }
          wheelPointerStartedInside = false;
        };
        docClickHandler = (e) => {
          if (!activeWheel) return;
          if (wheelPointerStartedInside || Date.now() < wheelSuppressClickUntil || activeWheel.dragging) return;
          if (!isPathInsideWheel(e)) closeWheel({ restoreFocus: false });
        };
        docKeydownHandler = (e) => {
          if (!e || e.isComposing || e.keyCode === 229 || activeWheel?.isImeKeySuppressed?.(e)) return;
          if (e.key === 'Escape' && activeWheel) {
            e.preventDefault?.();
            e.stopPropagation?.();
            closeWheel({ restoreFocus: true });
          }
        };
        doc.addEventListener('pointerdown', docPointerDownHandler, true);
        doc.addEventListener('pointerup', docPointerUpHandler, true);
        doc.addEventListener('pointercancel', docPointerUpHandler, true);
        doc.addEventListener('click', docClickHandler);
        doc.addEventListener('keydown', docKeydownHandler);
        docVisChangeHandler = () => {
          if (priceAnimator.isDirty() && !isPlanWindowHiddenOrMinimized(doc, win)) {
            schedulePriceBadgeRecalibrate();
          }
        };
        doc.addEventListener('visibilitychange', docVisChangeHandler);
      }
      if (win && typeof win.addEventListener === 'function' && !winEventsBound) {
        winEventsBound = true;
        winResizeHandler = () => {
          schedulePriceBadgeRecalibrate();
        };
        winBlurHandler = () => {
          wheelPointerStartedInside = false;
          wheelSuppressClickUntil = 0;
        };
        winFocusHandler = () => {
          if (priceAnimator.isDirty() && !isPlanWindowHiddenOrMinimized(doc, win)) {
            schedulePriceBadgeRecalibrate();
          }
        };
        win.addEventListener('resize', winResizeHandler);
        win.addEventListener('blur', winBlurHandler);
        win.addEventListener('focus', winFocusHandler);
      }
    }

    function destroy() {
      destroyed = true;
      if (tierBumpTimer) {
        clearTimeout(tierBumpTimer);
        tierBumpTimer = 0;
      }
      cancelInlinePriceEdit();
      closeWheel({ restoreFocus: false });
      priceAnimator.reset();
      cancelWinResizeRaf();
      if (doc && typeof doc.removeEventListener === 'function' && docEventsBound) {
        if (docPointerDownHandler) doc.removeEventListener('pointerdown', docPointerDownHandler, true);
        if (docPointerUpHandler) {
          doc.removeEventListener('pointerup', docPointerUpHandler, true);
          doc.removeEventListener('pointercancel', docPointerUpHandler, true);
        }
        if (docClickHandler) doc.removeEventListener('click', docClickHandler);
        if (docKeydownHandler) doc.removeEventListener('keydown', docKeydownHandler);
        if (docVisChangeHandler) doc.removeEventListener('visibilitychange', docVisChangeHandler);
        docPointerDownHandler = null;
        docPointerUpHandler = null;
        docClickHandler = null;
        docKeydownHandler = null;
        docVisChangeHandler = null;
        docEventsBound = false;
      }
      if (win && typeof win.removeEventListener === 'function' && winEventsBound) {
        if (winResizeHandler) win.removeEventListener('resize', winResizeHandler);
        if (winBlurHandler) win.removeEventListener('blur', winBlurHandler);
        if (winFocusHandler) win.removeEventListener('focus', winFocusHandler);
        winResizeHandler = null;
        winBlurHandler = null;
        winFocusHandler = null;
        winEventsBound = false;
      }
    }

    return {
      bindDomEvents,
      ensureAllStylesInjected,
      syncPlanRedesignUi,
      syncTierMaterialDom,
      animatePriceBadge,
      openWheel,
      closeWheel,
      setTier,
      beginInlinePriceEdit,
      cancelInlinePriceEdit,
      triggerMetalGlint,
      setPrefs,
      getPrefs,
      getActiveWheel: () => activeWheel,
      getActiveWheelTarget: () => activeWheelTarget,
      isWheelPointerActive,
      isInlineEditing: () => inlineEditActive,
      isPriceBadgeDirty: () => priceAnimator.isDirty(),
      getPriceAnimatorState: () => priceAnimator.getState(),
      destroy,
      dispose: destroy
    };
  }

  const exported = {
    PLAN_REDESIGN_STYLE_ID,
    PLAN_REDESIGN_I18N,
    PLAN_REGION_CATALOG,
    GROUP_ORDER,
    VALID_PRICE_ANIMS,
    VALID_PLATINUM_PRESETS,
    VALID_GOLD_PRESETS,
    getPlanRedesignCopy,
    findCatalogRegion,
    findCatalogByCurrency,
    getLocalizedRegionName,
    getLocalizedCurrencyName,
    stripEmojiFlags,
    renderRegionFlagSvg,
    LANGUAGE_FLAG_CODE_MAP,
    LANGUAGE_WHEEL_META,
    LANGUAGE_WHEEL_GROUP_ORDER,
    resolveLanguageFlagCode,
    renderLanguageFlagSvg,
    getLanguageWheelCatalog,
    normalizePlanUiPrefs,
    getLatestPlanUiPrefs,
    resolveVisualTierMeta,
    resolveAccountVisualTierMeta,
    applyTierBadgeToElement,
    buildMetallicTierBadgeCss,
    MAX_SAFE_PLAN_AMOUNT,
    sanitizeMoneyAmount,
    roundCurrencyAmount,
    formatCompactMoneyNumber,
    formatPlainMoneyNumber,
    calcPlanPriceForCountryAndCurrency,
    isCrossRegionState,
    isIndependentCurrencyState,
    buildTierOptionDisplayMeta,
    buildPlanRedesignCss,
    ensurePlanRedesignStyles,
    PlanBlurWheel,
    LanguageBlurWheel,
    openLanguageWheelPopover,
    createPriceCapsuleAnimator,
    createPlanPageRedesignController
  };

  if (globalRoot && typeof globalRoot === 'object') {
    globalRoot.AGPlanPageRedesign = exported;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
