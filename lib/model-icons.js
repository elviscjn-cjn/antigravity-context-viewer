'use strict';

const MODEL_ICON_SYMBOLS = Object.freeze({
  openai: '<symbol id="cv-logo-openai" fill="currentColor" fill-rule="evenodd" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M21.55 10.004a5.416 5.416 0 00-.478-4.501c-1.217-2.09-3.662-3.166-6.05-2.66A5.59 5.59 0 0010.831 1C8.39.995 6.224 2.546 5.473 4.838A5.553 5.553 0 001.76 7.496a5.487 5.487 0 00.691 6.5 5.416 5.416 0 00.477 4.502c1.217 2.09 3.662 3.165 6.05 2.66A5.586 5.586 0 0013.168 23c2.443.006 4.61-1.546 5.361-3.84a5.553 5.553 0 003.715-2.66 5.488 5.488 0 00-.693-6.497v.001zm-8.381 11.558a4.199 4.199 0 01-2.675-.954c.034-.018.093-.05.132-.074l4.44-2.53a.71.71 0 00.364-.623v-6.176l1.877 1.069c.02.01.033.029.036.05v5.115c-.003 2.274-1.87 4.118-4.174 4.123zM4.192 17.78a4.059 4.059 0 01-.498-2.763c.032.02.09.055.131.078l4.44 2.53c.225.13.504.13.73 0l5.42-3.088v2.138a.068.068 0 01-.027.057L9.9 19.288c-1.999 1.136-4.552.46-5.707-1.51h-.001zM3.023 8.216A4.15 4.15 0 015.198 6.41l-.002.151v5.06a.711.711 0 00.364.624l5.42 3.087-1.876 1.07a.067.067 0 01-.063.005l-4.489-2.559c-1.995-1.14-2.679-3.658-1.53-5.63h.001zm15.417 3.54l-5.42-3.088L14.896 7.6a.067.067 0 01.063-.006l4.489 2.557c1.998 1.14 2.683 3.662 1.529 5.633a4.163 4.163 0 01-2.174 1.807V12.38a.71.71 0 00-.363-.623zm1.867-2.773a6.04 6.04 0 00-.132-.078l-4.44-2.53a.731.731 0 00-.729 0l-5.42 3.088V7.325a.068.068 0 01.027-.057L14.1 4.713c2-1.137 4.555-.46 5.707 1.513.487.833.664 1.809.499 2.757h.001zm-11.741 3.81l-1.877-1.068a.065.065 0 01-.036-.051V6.559c.001-2.277 1.873-4.122 4.181-4.12.976 0 1.92.338 2.671.954-.034.018-.092.05-.131.073l-4.44 2.53a.71.71 0 00-.365.623l-.003 6.173v.002zm1.02-2.168L12 9.25l2.414 1.375v2.75L12 14.75l-2.415-1.375v-2.75z"></path></symbol>',
  claude: '<symbol id="cv-logo-claude" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z" fill="#D97757" fill-rule="nonzero"></path></symbol>',
  deepseek: '<symbol id="cv-logo-deepseek" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M23.748 4.482c-.254-.124-.364.113-.512.234-.051.039-.094.09-.137.136-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.156-.708-.311-.955-.65-.172-.241-.219-.51-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.093.172.187.129.323-.082.28-.18.552-.266.833-.055.179-.137.217-.329.14a5.526 5.526 0 01-1.736-1.18c-.857-.828-1.631-1.742-2.597-2.458a11.365 11.365 0 00-.689-.471c-.985-.957.13-1.743.388-1.836.27-.098.093-.432-.779-.428-.872.004-1.67.295-2.687.684a3.055 3.055 0 01-.465.137 9.597 9.597 0 00-2.883-.102c-1.885.21-3.39 1.102-4.497 2.623C.082 8.606-.231 10.684.152 12.85c.403 2.284 1.569 4.175 3.36 5.653 1.858 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.133-.284 4.994-1.86.47.234.962.327 1.78.397.63.059 1.236-.03 1.705-.128.735-.156.684-.837.419-.961-2.155-1.004-1.682-.595-2.113-.926 1.096-1.296 2.746-2.642 3.392-7.003.05-.347.007-.565 0-.845-.004-.17.035-.237.23-.256a4.173 4.173 0 001.545-.475c1.396-.763 1.96-2.015 2.093-3.517.02-.23-.004-.467-.247-.588zM11.581 18c-2.089-1.642-3.102-2.183-3.52-2.16-.392.024-.321.471-.235.763.09.288.207.486.371.739.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.167-1.361-.802-2.5-1.86-3.301-3.307-.774-1.393-1.224-2.887-1.298-4.482-.02-.386.093-.522.477-.592a4.696 4.696 0 011.529-.039c2.132.312 3.946 1.265 5.468 2.774.868.86 1.525 1.887 2.202 2.891.72 1.066 1.494 2.082 2.48 2.914.348.292.625.514.891.677-.802.09-2.14.11-3.054-.614zm1-6.44a.306.306 0 01.415-.287.302.302 0 01.2.288.306.306 0 01-.31.307.303.303 0 01-.304-.308zm3.11 1.596c-.2.081-.399.151-.59.16a1.245 1.245 0 01-.798-.254c-.274-.23-.47-.358-.552-.758a1.73 1.73 0 01.016-.588c.07-.327-.008-.537-.239-.727-.187-.156-.426-.199-.688-.199a.559.559 0 01-.254-.078c-.11-.054-.2-.19-.114-.358.028-.054.16-.186.192-.21.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.391.451.462.576.685.914.176.265.336.537.445.848.067.195-.019.354-.25.452z" fill="#4D6BFE"></path></symbol>',
  gemini: '<symbol id="cv-logo-gemini" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill="#3186FF"></path><path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill="url(#lobe-icons-gemini-fill-0)"></path><path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill="url(#lobe-icons-gemini-fill-1)"></path><path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill="url(#lobe-icons-gemini-fill-2)"></path><defs><linearGradient gradientUnits="userSpaceOnUse" id="lobe-icons-gemini-fill-0" x1="7" x2="11" y1="15.5" y2="12"><stop stop-color="#08B962"></stop><stop offset="1" stop-color="#08B962" stop-opacity="0"></stop></linearGradient><linearGradient gradientUnits="userSpaceOnUse" id="lobe-icons-gemini-fill-1" x1="8" x2="11.5" y1="5.5" y2="11"><stop stop-color="#F94543"></stop><stop offset="1" stop-color="#F94543" stop-opacity="0"></stop></linearGradient><linearGradient gradientUnits="userSpaceOnUse" id="lobe-icons-gemini-fill-2" x1="3.5" x2="17.5" y1="13.5" y2="12"><stop stop-color="#FABC12"></stop><stop offset=".46" stop-color="#FABC12" stop-opacity="0"></stop></linearGradient></defs></symbol>',
  qwen: '<symbol id="cv-logo-qwen" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12.604 1.34c.393.69.784 1.382 1.174 2.075a.18.18 0 00.157.091h5.552c.174 0 .322.11.446.327l1.454 2.57c.19.337.24.478.024.837-.26.43-.513.864-.76 1.3l-.367.658c-.106.196-.223.28-.04.512l2.652 4.637c.172.301.111.494-.043.77-.437.785-.882 1.564-1.335 2.34-.159.272-.352.375-.68.37-.777-.016-1.552-.01-2.327.016a.099.099 0 00-.081.05 575.097 575.097 0 01-2.705 4.74c-.169.293-.38.363-.725.364-.997.003-2.002.004-3.017.002a.537.537 0 01-.465-.271l-1.335-2.323a.09.09 0 00-.083-.049H4.982c-.285.03-.553-.001-.805-.092l-1.603-2.77a.543.543 0 01-.002-.54l1.207-2.12a.198.198 0 000-.197 550.951 550.951 0 01-1.875-3.272l-.79-1.395c-.16-.31-.173-.496.095-.965.465-.813.927-1.625 1.387-2.436.132-.234.304-.334.584-.335a338.3 338.3 0 012.589-.001.124.124 0 00.107-.063l2.806-4.895a.488.488 0 01.422-.246c.524-.001 1.053 0 1.583-.006L11.704 1c.341-.003.724.032.9.34zm-3.432.403a.06.06 0 00-.052.03L6.254 6.788a.157.157 0 01-.135.078H3.253c-.056 0-.07.025-.041.074l5.81 10.156c.025.042.013.062-.034.063l-2.795.015a.218.218 0 00-.2.116l-1.32 2.31c-.044.078-.021.118.068.118l5.716.008c.046 0 .08.02.104.061l1.403 2.454c.046.081.092.082.139 0l5.006-8.76.783-1.382a.055.055 0 01.096 0l1.424 2.53a.122.122 0 00.107.062l2.763-.02a.04.04 0 00.035-.02.041.041 0 000-.04l-2.9-5.086a.108.108 0 010-.113l.293-.507 1.12-1.977c.024-.041.012-.062-.035-.062H9.2c-.059 0-.073-.026-.043-.077l1.434-2.505a.107.107 0 000-.114L9.225 1.774a.06.06 0 00-.053-.031zm6.29 8.02c.046 0 .058.02.034.06l-.832 1.465-2.613 4.585a.056.056 0 01-.05.029.058.058 0 01-.05-.029L8.498 9.841c-.02-.034-.01-.052.028-.054l.216-.012 6.722-.012z" fill="url(#lobe-icons-qwen-fill)" fill-rule="nonzero"></path><defs><linearGradient id="lobe-icons-qwen-fill" x1="0%" x2="100%" y1="0%" y2="0%"><stop offset="0%" stop-color="#6336E7" stop-opacity=".84"></stop><stop offset="100%" stop-color="#6F69F7" stop-opacity=".84"></stop></linearGradient></defs></symbol>',
  grok: '<symbol id="cv-logo-grok" fill="currentColor" fill-rule="evenodd" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M9.27 15.29l7.978-5.897c.391-.29.95-.177 1.137.272.98 2.369.542 5.215-1.41 7.169-1.951 1.954-4.667 2.382-7.149 1.406l-2.711 1.257c3.889 2.661 8.611 2.003 11.562-.953 2.341-2.344 3.066-5.539 2.388-8.42l.006.007c-.983-4.232.242-5.924 2.75-9.383.06-.082.12-.164.179-.248l-3.301 3.305v-.01L9.267 15.292M7.623 16.723c-2.792-2.67-2.31-6.801.071-9.184 1.761-1.763 4.647-2.483 7.166-1.425l2.705-1.25a7.808 7.808 0 00-1.829-1A8.975 8.975 0 005.984 5.83c-2.533 2.536-3.33 6.436-1.962 9.764 1.022 2.487-.653 4.246-2.34 6.022-.599.63-1.199 1.259-1.682 1.925l7.62-6.815"></path></symbol>',
  kimi: '<symbol id="cv-logo-kimi" fill="currentColor" fill-rule="evenodd" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M19.738 5.776c.163-.209.306-.4.457-.585.07-.087.064-.153-.004-.244-.655-.861-.717-1.817-.34-2.787.283-.73.909-1.072 1.674-1.145.477-.045.945.004 1.379.236.57.305.902.77 1.01 1.412.086.512.07 1.012-.075 1.508-.257.878-.888 1.333-1.753 1.448-.718.096-1.446.108-2.17.157-.056.004-.113 0-.178 0z" fill="#027AFF"></path><path d="M17.962 1.844h-4.326l-3.425 7.81H5.369V1.878H1.5V22h3.87v-8.477h6.824a3.025 3.025 0 002.743-1.75V22h3.87v-8.477a3.87 3.87 0 00-3.588-3.86v-.01h-2.125a3.94 3.94 0 002.323-2.12l2.545-5.689z"></path></symbol>',
  minimax: '<symbol id="cv-logo-minimax" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="lobe-icons-minimax-fill" x1="0%" x2="100.182%" y1="50.057%" y2="50.057%"><stop offset="0%" stop-color="#E2167E"></stop><stop offset="100%" stop-color="#FE603C"></stop></linearGradient></defs><path d="M16.278 2c1.156 0 2.093.927 2.093 2.07v12.501a.74.74 0 00.744.709.74.74 0 00.743-.709V9.099a2.06 2.06 0 012.071-2.049A2.06 2.06 0 0124 9.1v6.561a.649.649 0 01-.652.645.649.649 0 01-.653-.645V9.1a.762.762 0 00-.766-.758.762.762 0 00-.766.758v7.472a2.037 2.037 0 01-2.048 2.026 2.037 2.037 0 01-2.048-2.026v-12.5a.785.785 0 00-.788-.753.785.785 0 00-.789.752l-.001 15.904A2.037 2.037 0 0113.441 22a2.037 2.037 0 01-2.048-2.026V18.04c0-.356.292-.645.652-.645.36 0 .652.289.652.645v1.934c0 .263.142.506.372.638.23.131.514.131.744 0a.734.734 0 00.372-.638V4.07c0-1.143.937-2.07 2.093-2.07zm-5.674 0c1.156 0 2.093.927 2.093 2.07v11.523a.648.648 0 01-.652.645.648.648 0 01-.652-.645V4.07a.785.785 0 00-.789-.78.785.785 0 00-.789.78v14.013a2.06 2.06 0 01-2.07 2.048 2.06 2.06 0 01-2.071-2.048V9.1a.762.762 0 00-.766-.758.762.762 0 00-.766.758v3.8a2.06 2.06 0 01-2.071 2.049A2.06 2.06 0 010 12.9v-1.378c0-.357.292-.646.652-.646.36 0 .653.29.653.646V12.9c0 .418.343.757.766.757s.766-.339.766-.757V9.099a2.06 2.06 0 012.07-2.048 2.06 2.06 0 012.071 2.048v8.984c0 .419.343.758.767.758.423 0 .766-.339.766-.758V4.07c0-1.143.937-2.07 2.093-2.07z" fill="url(#lobe-icons-minimax-fill)" fill-rule="nonzero"></path></symbol>',
  zhipu: '<symbol id="cv-logo-zhipu" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M11.991 23.503a.24.24 0 00-.244.248.24.24 0 00.244.249.24.24 0 00.245-.249.24.24 0 00-.22-.247l-.025-.001zM9.671 5.365a1.697 1.697 0 011.099 2.132l-.071.172-.016.04-.018.054c-.07.16-.104.32-.104.498-.035.71.47 1.279 1.186 1.314h.366c1.309.053 2.338 1.173 2.286 2.523-.052 1.332-1.152 2.38-2.478 2.327h-.174c-.715.018-1.274.64-1.239 1.368 0 .124.018.23.053.337.209.373.54.658.96.8.75.23 1.517-.125 1.9-.782l.018-.035c.402-.64 1.17-.96 1.92-.711.854.284 1.378 1.226 1.099 2.167a1.661 1.661 0 01-2.077 1.102 1.711 1.711 0 01-.907-.711l-.017-.035c-.2-.323-.463-.58-.851-.711l-.056-.018a1.646 1.646 0 00-1.954.746 1.66 1.66 0 01-1.065.764 1.677 1.677 0 01-1.989-1.279c-.209-.906.332-1.83 1.257-2.043a1.51 1.51 0 01.296-.035h.018c.68-.071 1.151-.622 1.116-1.333a1.307 1.307 0 00-.227-.693 2.515 2.515 0 01-.366-1.403 2.39 2.39 0 01.366-1.208c.14-.195.21-.444.227-.693.018-.71-.506-1.261-1.186-1.332l-.07-.018a1.43 1.43 0 01-.299-.07l-.05-.019a1.7 1.7 0 01-1.047-2.114 1.68 1.68 0 012.094-1.101zm-5.575 10.11c.26-.264.639-.367.994-.27.355.096.633.379.728.74.095.362-.007.748-.267 1.013-.402.41-1.053.41-1.455 0a1.062 1.062 0 010-1.482zm14.845-.294c.359-.09.738.024.992.297.254.274.344.665.237 1.025-.107.36-.396.634-.756.718-.551.128-1.1-.22-1.23-.781a1.05 1.05 0 01.757-1.26zm-.064-4.39c.314.32.49.753.49 1.206 0 .452-.176.886-.49 1.206-.315.32-.74.5-1.185.5-.444 0-.87-.18-1.184-.5a1.727 1.727 0 010-2.412 1.654 1.654 0 012.369 0zm-11.243.163c.364.484.447 1.128.218 1.691a1.665 1.665 0 01-2.188.923c-.855-.36-1.26-1.358-.907-2.228a1.68 1.68 0 011.33-1.038c.593-.08 1.183.169 1.547.652zm11.545-4.221c.368 0 .708.2.892.524.184.324.184.724 0 1.048a1.026 1.026 0 01-.892.524c-.568 0-1.03-.47-1.03-1.048 0-.579.462-1.048 1.03-1.048zm-14.358 0c.368 0 .707.2.891.524.184.324.184.724 0 1.048a1.026 1.026 0 01-.891.524c-.569 0-1.03-.47-1.03-1.048 0-.579.461-1.048 1.03-1.048zm10.031-1.475c.925 0 1.675.764 1.675 1.706s-.75 1.705-1.675 1.705-1.674-.763-1.674-1.705c0-.942.75-1.706 1.674-1.706zm-2.626-.684c.362-.082.653-.356.761-.718a1.062 1.062 0 00-.238-1.028 1.017 1.017 0 00-.996-.294c-.547.14-.881.7-.752 1.257.13.558.675.907 1.225.783zm0 16.876c.359-.087.644-.36.75-.72a1.062 1.062 0 00-.237-1.019 1.018 1.018 0 00-.985-.301 1.037 1.037 0 00-.762.717c-.108.361-.017.754.239 1.028.245.263.606.377.953.305l.043-.01zM17.19 3.5a.631.631 0 00.628-.64c0-.355-.279-.64-.628-.64a.631.631 0 00-.628.64c0 .355.28.64.628.64zm-10.38 0a.631.631 0 00.628-.64c0-.355-.28-.64-.628-.64a.631.631 0 00-.628.64c0 .355.279.64.628.64zm-5.182 7.852a.631.631 0 00-.628.64c0 .354.28.639.628.639a.63.63 0 00.627-.606l.001-.034a.62.62 0 00-.628-.64zm5.182 9.13a.631.631 0 00-.628.64c0 .355.279.64.628.64a.631.631 0 00.628-.64c0-.355-.28-.64-.628-.64zm10.38.018a.631.631 0 00-.628.64c0 .355.28.64.628.64a.631.631 0 00.628-.64c0-.355-.279-.64-.628-.64zm5.182-9.148a.631.631 0 00-.628.64c0 .354.279.639.628.639a.631.631 0 00.628-.64c0-.355-.28-.64-.628-.64zm-.384-4.992a.24.24 0 00.244-.249.24.24 0 00-.244-.249.24.24 0 00-.244.249c0 .142.122.249.244.249zM11.991.497a.24.24 0 00.245-.248A.24.24 0 0011.99 0a.24.24 0 00-.244.249c0 .133.108.236.223.247l.021.001zM2.011 6.36a.24.24 0 00.245-.249.24.24 0 00-.244-.249.24.24 0 00-.244.249.24.24 0 00.244.249zm0 11.263a.24.24 0 00-.243.248.24.24 0 00.244.249.24.24 0 00.244-.249.252.252 0 00-.244-.248zm19.995-.018a.24.24 0 00-.245.248.24.24 0 00.245.25.24.24 0 00.244-.25.252.252 0 00-.244-.248z" fill="#3859FF" fill-rule="nonzero"></path></symbol>',
  mistral: '<symbol id="cv-logo-mistral" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M3.428 3.4h3.429v3.428H3.428V3.4zm13.714 0h3.43v3.428h-3.43V3.4z" fill="gold"></path><path d="M3.428 6.828h6.857v3.429H3.429V6.828zm10.286 0h6.857v3.429h-6.857V6.828z" fill="#FFAF00"></path><path d="M3.428 10.258h17.144v3.428H3.428v-3.428z" fill="#FF8205"></path><path d="M3.428 13.686h3.429v3.428H3.428v-3.428zm6.858 0h3.429v3.428h-3.429v-3.428zm6.856 0h3.43v3.428h-3.43v-3.428z" fill="#FA500F"></path><path d="M0 17.114h10.286v3.429H0v-3.429zm13.714 0H24v3.429H13.714v-3.429z" fill="#E10500"></path></symbol>',
  meta: '<symbol id="cv-logo-meta" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M6.897 4h-.024l-.031 2.615h.022c1.715 0 3.046 1.357 5.94 6.246l.175.297.012.02 1.62-2.438-.012-.019a48.763 48.763 0 00-1.098-1.716 28.01 28.01 0 00-1.175-1.629C10.413 4.932 8.812 4 6.896 4z" fill="url(#lobe-icons-meta-fill-0)"></path><path d="M6.873 4C4.95 4.01 3.247 5.258 2.02 7.17a4.352 4.352 0 00-.01.017l2.254 1.231.011-.017c.718-1.083 1.61-1.774 2.568-1.785h.021L6.896 4h-.023z" fill="url(#lobe-icons-meta-fill-1)"></path><path d="M2.019 7.17l-.011.017C1.2 8.447.598 9.995.274 11.664l-.005.022 2.534.6.004-.022c.27-1.467.786-2.828 1.456-3.845l.011-.017L2.02 7.17z" fill="url(#lobe-icons-meta-fill-2)"></path><path d="M2.807 12.264l-2.533-.6-.005.022c-.177.918-.267 1.851-.269 2.786v.023l2.598.233v-.023a12.591 12.591 0 01.21-2.44z" fill="url(#lobe-icons-meta-fill-3)"></path><path d="M2.677 15.537a5.462 5.462 0 01-.079-.813v-.022L0 14.468v.024a8.89 8.89 0 00.146 1.652l2.535-.585a4.106 4.106 0 01-.004-.022z" fill="url(#lobe-icons-meta-fill-4)"></path><path d="M3.27 16.89c-.284-.31-.484-.756-.589-1.328l-.004-.021-2.535.585.004.021c.192 1.01.568 1.85 1.106 2.487l.014.017 2.018-1.745a2.106 2.106 0 01-.015-.016z" fill="url(#lobe-icons-meta-fill-5)"></path><path d="M10.78 9.654c-1.528 2.35-2.454 3.825-2.454 3.825-2.035 3.2-2.739 3.917-3.871 3.917a1.545 1.545 0 01-1.186-.508l-2.017 1.744.014.017C2.01 19.518 3.058 20 4.356 20c1.963 0 3.374-.928 5.884-5.33l1.766-3.13a41.283 41.283 0 00-1.227-1.886z" fill="#0082FB"></path><path d="M13.502 5.946l-.016.016c-.4.43-.786.908-1.16 1.416.378.483.768 1.024 1.175 1.63.48-.743.928-1.345 1.367-1.807l.016-.016-1.382-1.24z" fill="url(#lobe-icons-meta-fill-6)"></path><path d="M20.918 5.713C19.853 4.633 18.583 4 17.225 4c-1.432 0-2.637.787-3.723 1.944l-.016.016 1.382 1.24.016-.017c.715-.747 1.408-1.12 2.176-1.12.826 0 1.6.39 2.27 1.075l.015.016 1.589-1.425-.016-.016z" fill="#0082FB"></path><path d="M23.998 14.125c-.06-3.467-1.27-6.566-3.064-8.396l-.016-.016-1.588 1.424.015.016c1.35 1.392 2.277 3.98 2.361 6.971v.023h2.292v-.022z" fill="url(#lobe-icons-meta-fill-7)"></path><path d="M23.998 14.15v-.023h-2.292v.022c.004.14.006.282.006.424 0 .815-.121 1.474-.368 1.95l-.011.022 1.708 1.782.013-.02c.62-.96.946-2.293.946-3.91 0-.083 0-.165-.002-.247z" fill="url(#lobe-icons-meta-fill-8)"></path><path d="M21.344 16.52l-.011.02c-.214.402-.519.67-.917.787l.778 2.462a3.493 3.493 0 00.438-.182 3.558 3.558 0 001.366-1.218l.044-.065.012-.02-1.71-1.784z" fill="url(#lobe-icons-meta-fill-9)"></path><path d="M19.92 17.393c-.262 0-.492-.039-.718-.14l-.798 2.522c.449.153.927.222 1.46.222.492 0 .943-.073 1.352-.215l-.78-2.462c-.167.05-.341.075-.517.073z" fill="url(#lobe-icons-meta-fill-10)"></path><path d="M18.323 16.534l-.014-.017-1.836 1.914.016.017c.637.682 1.246 1.105 1.937 1.337l.797-2.52c-.291-.125-.573-.353-.9-.731z" fill="url(#lobe-icons-meta-fill-11)"></path><path d="M18.309 16.515c-.55-.642-1.232-1.712-2.303-3.44l-1.396-2.336-.011-.02-1.62 2.438.012.02.989 1.668c.959 1.61 1.74 2.774 2.493 3.585l.016.016 1.834-1.914a2.353 2.353 0 01-.014-.017z" fill="url(#lobe-icons-meta-fill-12)"></path><defs><linearGradient id="lobe-icons-meta-fill-0" x1="75.897%" x2="26.312%" y1="89.199%" y2="12.194%"><stop offset=".06%" stop-color="#0867DF"></stop><stop offset="45.39%" stop-color="#0668E1"></stop><stop offset="85.91%" stop-color="#0064E0"></stop></linearGradient><linearGradient id="lobe-icons-meta-fill-1" x1="21.67%" x2="97.068%" y1="75.874%" y2="23.985%"><stop offset="13.23%" stop-color="#0064DF"></stop><stop offset="99.88%" stop-color="#0064E0"></stop></linearGradient><linearGradient id="lobe-icons-meta-fill-2" x1="38.263%" x2="60.895%" y1="89.127%" y2="16.131%"><stop offset="1.47%" stop-color="#0072EC"></stop><stop offset="68.81%" stop-color="#0064DF"></stop></linearGradient><linearGradient id="lobe-icons-meta-fill-3" x1="47.032%" x2="52.15%" y1="90.19%" y2="15.745%"><stop offset="7.31%" stop-color="#007CF6"></stop><stop offset="99.43%" stop-color="#0072EC"></stop></linearGradient><linearGradient id="lobe-icons-meta-fill-4" x1="52.155%" x2="47.591%" y1="58.301%" y2="37.004%"><stop offset="7.31%" stop-color="#007FF9"></stop><stop offset="100%" stop-color="#007CF6"></stop></linearGradient><linearGradient id="lobe-icons-meta-fill-5" x1="37.689%" x2="61.961%" y1="12.502%" y2="63.624%"><stop offset="7.31%" stop-color="#007FF9"></stop><stop offset="100%" stop-color="#0082FB"></stop></linearGradient><linearGradient id="lobe-icons-meta-fill-6" x1="34.808%" x2="62.313%" y1="68.859%" y2="23.174%"><stop offset="27.99%" stop-color="#007FF8"></stop><stop offset="91.41%" stop-color="#0082FB"></stop></linearGradient><linearGradient id="lobe-icons-meta-fill-7" x1="43.762%" x2="57.602%" y1="6.235%" y2="98.514%"><stop offset="0%" stop-color="#0082FB"></stop><stop offset="99.95%" stop-color="#0081FA"></stop></linearGradient><linearGradient id="lobe-icons-meta-fill-8" x1="60.055%" x2="39.88%" y1="4.661%" y2="69.077%"><stop offset="6.19%" stop-color="#0081FA"></stop><stop offset="100%" stop-color="#0080F9"></stop></linearGradient><linearGradient id="lobe-icons-meta-fill-9" x1="30.282%" x2="61.081%" y1="59.32%" y2="33.244%"><stop offset="0%" stop-color="#027AF3"></stop><stop offset="100%" stop-color="#0080F9"></stop></linearGradient><linearGradient id="lobe-icons-meta-fill-10" x1="20.433%" x2="82.112%" y1="50.001%" y2="50.001%"><stop offset="0%" stop-color="#0377EF"></stop><stop offset="99.94%" stop-color="#0279F1"></stop></linearGradient><linearGradient id="lobe-icons-meta-fill-11" x1="40.303%" x2="72.394%" y1="35.298%" y2="57.811%"><stop offset=".19%" stop-color="#0471E9"></stop><stop offset="100%" stop-color="#0377EF"></stop></linearGradient><linearGradient id="lobe-icons-meta-fill-12" x1="32.254%" x2="68.003%" y1="19.719%" y2="84.908%"><stop offset="27.65%" stop-color="#0867DF"></stop><stop offset="100%" stop-color="#0471E9"></stop></linearGradient></defs></symbol>',
  custom: '<symbol id="cv-logo-custom" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M6.5 19h10.8a4.2 4.2 0 00.74-8.33 5.5 5.5 0 00-10.67-1.6A4.5 4.5 0 006.5 19z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path><circle cx="12" cy="13.5" r="1.6" fill="#3B82F6"></circle><path d="M12 10.2v1.7M9.2 15.1l1.4-.8M14.8 15.1l-1.4-.8" stroke="#3B82F6" stroke-width="1.5" stroke-linecap="round"></path></symbol>'
});

const MODEL_ICON_SPRITE = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" aria-hidden="true" style="position:absolute">${Object.values(MODEL_ICON_SYMBOLS).join('')}</svg>`;

const THINKING_SUFFIX_RE = /(?:\s+(?:[\u00b7\u2022\-\u2014]\s*)?|\s*\(|[\u00b7\u2022\-\u2014]\s*)(?:Extra\s+High|Off|Minimal|Low|Medium|High|XHigh|Max|\u5173\u95ed|\u95dc\u9589|\u6781\u4f4e|\u6975\u4f4e|\u6700\u5c0f|\u4f4e\u601d\u8003|\u4f4e|\u4e2d\u7b49|\u4e2d|\u9ad8\u601d\u8003|\u9ad8|\u8d85\u9ad8|\u6700\u9ad8|\u6700\u5927)\)?\s*$/i;

const ICON_LRU_MISS = Symbol('icon_lru_miss');
function createBoundedIconLru(maxSize) {
  const store = new Map();
  return {
    get(key) {
      if (!store.has(key)) return ICON_LRU_MISS;
      const val = store.get(key);
      store.delete(key);
      store.set(key, val);
      return val;
    },
    set(key, val) {
      if (store.has(key)) store.delete(key);
      store.set(key, val);
      if (store.size > maxSize) {
        const oldest = store.keys().next().value;
        if (oldest !== undefined) store.delete(oldest);
      }
      return val;
    },
    clear() {
      store.clear();
    }
  };
}

const STRIP_SUFFIX_CACHE = createBoundedIconLru(512);
const RESOLVE_BRAND_CACHE = createBoundedIconLru(512);
const SVG_MARKUP_CACHE = createBoundedIconLru(128);
const SVG_DATA_URI_CACHE = createBoundedIconLru(64);

function clearModelIconCachesForTest() {
  STRIP_SUFFIX_CACHE.clear();
  RESOLVE_BRAND_CACHE.clear();
  SVG_MARKUP_CACHE.clear();
  SVG_DATA_URI_CACHE.clear();
}

function stripThinkingEffortSuffix(raw) {
  const rawStr = raw == null ? '' : String(raw);
  const cached = STRIP_SUFFIX_CACHE.get(rawStr);
  if (cached !== ICON_LRU_MISS) return cached;
  let text = rawStr.trim();
  for (let i = 0; i < 3; i += 1) {
    const next = text.replace(THINKING_SUFFIX_RE, '').trim();
    if (!next || next === text) break;
    text = next;
  }
  return STRIP_SUFFIX_CACHE.set(rawStr, text);
}

const FAMILY_BRAND_PATTERNS = [
  ['deepseek', /(?:^|[\s/_.-])deepseek(?:[-_.:\s\d]|$)/i],
  ['claude', /(?:^|[\s/_.-])(?:claude|anthropic)(?:[-_.:\s\d]|$)/i],
  ['openai', /(?:^|[\s/_.-])(?:chatgpt|gpt|o1|o3|o4|codex|openai)(?:[-_.:\s\d]|$)/i],
  ['gemini', /(?:^|[\s/_.-])(?:gemini|gemma)(?:[-_.:\s\d]|$)/i],
  ['grok', /(?:^|[\s/_.-])grok(?:[-_.:\s\d]|$)/i],
  ['qwen', /(?:^|[\s/_.-])(?:qwen|qwq)(?:[-_.:\s\d]|$)/i],
  ['kimi', /(?:^|[\s/_.-])(?:kimi|moonshot)(?:[-_.:\s\d]|$)/i],
  ['minimax', /(?:^|[\s/_.-])minimax(?:[-_.:\s\d]|$)/i],
  ['zhipu', /(?:^|[\s/_.-])(?:glm|chatglm|zhipu)(?:[-_.:\s\d]|$)/i],
  ['mistral', /(?:^|[\s/_.-])(?:mistral|mixtral|codestral|devstral)(?:[-_.:\s\d]|$)/i],
  ['meta', /(?:^|[\s/_.-])(?:meta-)?llama(?:[-_.:\s\d]|$)/i]
];

function resolveModelBrand(meta) {
  let cacheKey = '';
  let input;
  if (typeof meta === 'string') {
    cacheKey = `s\0${meta}`;
    const cached = RESOLVE_BRAND_CACHE.get(cacheKey);
    if (cached !== ICON_LRU_MISS) return cached;
    input = { id: meta };
  } else if (meta && typeof meta === 'object') {
    const fBrand = meta.brand == null ? '' : String(meta.brand);
    const fUpstream = meta.upstreamId == null ? '' : String(meta.upstreamId);
    const fId = meta.id == null ? '' : String(meta.id);
    const fLabel = meta.label == null ? '' : String(meta.label);
    const fPreset = meta.preset == null ? '' : String(meta.preset);
    const fBaseUrl = meta.baseUrl == null ? '' : String(meta.baseUrl);
    const fProvName = meta.providerName == null ? '' : String(meta.providerName);
    const fProvId = meta.providerId == null ? '' : String(meta.providerId);
    const fProv = meta.provider == null ? '' : String(meta.provider);
    const fProto = meta.protocol == null ? '' : String(meta.protocol);
    cacheKey = `o\0${fBrand}\0${fUpstream}\0${fId}\0${fLabel}\0${fPreset}\0${fBaseUrl}\0${fProvName}\0${fProvId}\0${fProv}\0${fProto}`;
    const cached = RESOLVE_BRAND_CACHE.get(cacheKey);
    if (cached !== ICON_LRU_MISS) return cached;
    input = meta;
  } else {
    return null;
  }

  let resolved = null;
  if (input.brand && Object.prototype.hasOwnProperty.call(MODEL_ICON_SYMBOLS, input.brand)) {
    resolved = input.brand;
  }

  if (!resolved) {
    const modelCandidates = [input.upstreamId, input.id, input.label]
      .map((v) => String(v || '').trim())
      .filter(Boolean);
    outer: for (const raw of modelCandidates) {
      const cleaned = stripThinkingEffortSuffix(raw);
      const tail = cleaned.includes('/') ? cleaned.split('/').pop() : cleaned;
      for (const cand of [tail, cleaned]) {
        for (const [brand, re] of FAMILY_BRAND_PATTERNS) {
          if (re.test(cand)) {
            resolved = brand;
            break outer;
          }
        }
      }
    }
  }

  if (!resolved) {
    const preset = String(input.preset || '').trim().toLowerCase();
    if (preset && Object.prototype.hasOwnProperty.call(MODEL_ICON_SYMBOLS, preset)) {
      resolved = preset;
    } else {
      const baseUrl = String(input.baseUrl || '').trim().toLowerCase();
      const providerName = String(input.providerName || '').trim().toLowerCase();
      const providerId = String(input.providerId || input.provider || '').trim().toLowerCase();
      const protocol = String(input.protocol || '').trim().toLowerCase();
      const providerText = `${baseUrl} ${providerName} ${providerId}`;

      if (/deepseek\.com|\bdeepseek\b/i.test(providerText)) resolved = 'deepseek';
      else if (/openai\.com|\bopenai\b/i.test(providerText)) resolved = 'openai';
      else if (/anthropic\.com|\bclaude\b|\banthropic\b/i.test(providerText) || protocol === 'claude') resolved = 'claude';
      else if (/(?:^|[/.])x\.ai(?:[/:]|$)|\bxai\b|\bgrok\b/i.test(providerText)) resolved = 'grok';
      else if (/dashscope|aliyuncs\.com|\bqwen\b/i.test(providerText)) resolved = 'qwen';
      else if (/moonshot\.cn|moonshot\.ai|\bkimi\b/i.test(providerText)) resolved = 'kimi';
      else if (/minimax/i.test(providerText)) resolved = 'minimax';
      else if (/bigmodel\.cn|zhipuai|\bzhipu\b|\bglm\b/i.test(providerText)) resolved = 'zhipu';
      else if (/mistral\.ai|\bmistral\b/i.test(providerText)) resolved = 'mistral';
      else if (/googleapis\.com|generativelanguage|\bgemini\b/i.test(providerText)) resolved = 'gemini';
      else if (/meta\.ai|\bllama\b/i.test(providerText)) resolved = 'meta';
      else if (baseUrl || providerId || providerName || protocol) resolved = 'custom';
    }
  }

  return RESOLVE_BRAND_CACHE.set(cacheKey, resolved);
}

function getBrandSvgMarkup(brand, { theme = 'dark', size = 16 } = {}) {
  const key = Object.prototype.hasOwnProperty.call(MODEL_ICON_SYMBOLS, brand) ? brand : 'custom';
  const normTheme = theme === 'light' ? 'light' : 'dark';
  const cacheKey = `${key}|${normTheme}|${size}`;
  const cached = SVG_MARKUP_CACHE.get(cacheKey);
  if (cached !== ICON_LRU_MISS) return cached;
  const sym = MODEL_ICON_SYMBOLS[key];
  const color = normTheme === 'light' ? '#18181B' : '#ECECEF';
  const inner = sym
    .replace(/^<symbol\b[^>]*>/i, '')
    .replace(/<\/symbol>\s*$/i, '')
    .replace(/currentColor/g, color);
  const hasFillAttr = /fill="currentColor"/i.test(sym);
  const fillRuleMatch = sym.match(/fill-rule="([^"]+)"/i);
  const fillAttr = hasFillAttr ? ` fill="${color}"` : '';
  const fillRuleAttr = fillRuleMatch ? ` fill-rule="${fillRuleMatch[1]}"` : '';
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24"${fillAttr}${fillRuleAttr}>${inner}</svg>`;
  return SVG_MARKUP_CACHE.set(cacheKey, markup);
}

function getBrandSvgDataUri(brand, theme = 'dark') {
  const key = Object.prototype.hasOwnProperty.call(MODEL_ICON_SYMBOLS, brand) ? brand : 'custom';
  const normTheme = theme === 'light' ? 'light' : 'dark';
  const cacheKey = `${key}|${normTheme}`;
  const cached = SVG_DATA_URI_CACHE.get(cacheKey);
  if (cached !== ICON_LRU_MISS) return cached;
  const svg = getBrandSvgMarkup(key, { theme: normTheme, size: 24 });
  return SVG_DATA_URI_CACHE.set(cacheKey, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
}

function installModelIcons(sprite, getLabels, options) {
  const opts = (options && typeof options === 'object') ? options : {};
  const doc = new DOMParser().parseFromString(sprite, 'image/svg+xml');
  const suffixRe = /(?:\s+(?:[\u00b7\u2022\-\u2014]\s*)?|\s*\(|[\u00b7\u2022\-\u2014]\s*)(?:Extra\s+High|Off|Minimal|Low|Medium|High|XHigh|Max|\u5173\u95ed|\u95dc\u9589|\u6781\u4f4e|\u6975\u4f4e|\u6700\u5c0f|\u4f4e\u601d\u8003|\u4f4e|\u4e2d\u7b49|\u4e2d|\u9ad8\u601d\u8003|\u9ad8|\u8d85\u9ad8|\u6700\u9ad8|\u6700\u5927)\)?\s*$/i;
  const stripMemo = new Map();
  const findEntryMemo = new Map();
  const stripOneSuffix = (raw) => {
    const s = String(raw || '').trim();
    if (!s) return '';
    const next = s.replace(suffixRe, '').trim();
    return next && next !== s ? next : s;
  };
  const stripSuffix = (raw) => {
    const key = raw == null ? '' : String(raw);
    if (stripMemo.has(key)) return stripMemo.get(key);
    let s = key.trim();
    for (let i = 0; i < 3; i += 1) {
      const next = stripOneSuffix(s);
      if (!next || next === s) break;
      s = next;
    }
    if (stripMemo.size >= 256) stripMemo.delete(stripMemo.keys().next().value);
    stripMemo.set(key, s);
    return s;
  };
  const familyPatterns = [
    ['deepseek', /(?:^|[\s/_.-])deepseek(?:[-_.:\s\d]|$)/i],
    ['claude', /(?:^|[\s/_.-])(?:claude|anthropic)(?:[-_.:\s\d]|$)/i],
    ['openai', /(?:^|[\s/_.-])(?:chatgpt|gpt|o1|o3|o4|codex|openai)(?:[-_.:\s\d]|$)/i],
    ['gemini', /(?:^|[\s/_.-])(?:gemini|gemma)(?:[-_.:\s\d]|$)/i],
    ['grok', /(?:^|[\s/_.-])grok(?:[-_.:\s\d]|$)/i],
    ['qwen', /(?:^|[\s/_.-])(?:qwen|qwq)(?:[-_.:\s\d]|$)/i],
    ['kimi', /(?:^|[\s/_.-])(?:kimi|moonshot)(?:[-_.:\s\d]|$)/i],
    ['minimax', /(?:^|[\s/_.-])minimax(?:[-_.:\s\d]|$)/i],
    ['zhipu', /(?:^|[\s/_.-])(?:glm|chatglm|zhipu)(?:[-_.:\s\d]|$)/i],
    ['mistral', /(?:^|[\s/_.-])(?:mistral|mixtral|codestral|devstral)(?:[-_.:\s\d]|$)/i],
    ['meta', /(?:^|[\s/_.-])(?:meta-)?llama(?:[-_.:\s\d]|$)/i]
  ];
  const resolveBrandLocal = (entry) => {
    if (!entry) return null;
    if (entry.brand && doc.getElementById('cv-logo-' + entry.brand)) return entry.brand;
    const cands = [entry.upstreamId, entry.id, entry.label].map(v => String(v || '').trim()).filter(Boolean);
    for (const raw of cands) {
      const cleaned = stripSuffix(raw);
      const tail = cleaned.includes('/') ? cleaned.split('/').pop() : cleaned;
      for (const c of [tail, cleaned]) {
        for (const [b, re] of familyPatterns) if (re.test(c)) return b;
      }
    }
    const preset = String(entry.preset || '').trim().toLowerCase();
    if (preset && doc.getElementById('cv-logo-' + preset)) return preset;
    const pText = `${entry.baseUrl || ''} ${entry.providerName || ''} ${entry.providerId || entry.provider || ''}`.toLowerCase();
    const proto = String(entry.protocol || '').toLowerCase();
    if (/deepseek\.com|\bdeepseek\b/.test(pText)) return 'deepseek';
    if (/openai\.com|\bopenai\b/.test(pText)) return 'openai';
    if (/anthropic\.com|\bclaude\b|\banthropic\b/.test(pText) || proto === 'claude') return 'claude';
    if (/(?:^|[/.])x\.ai(?:[/:]|$)|\bxai\b|\bgrok\b/.test(pText)) return 'grok';
    if (/dashscope|aliyuncs\.com|\bqwen\b/.test(pText)) return 'qwen';
    if (/moonshot\.cn|moonshot\.ai|\bkimi\b/.test(pText)) return 'kimi';
    if (/minimax/.test(pText)) return 'minimax';
    if (/bigmodel\.cn|zhipuai|\bzhipu\b|\bglm\b/.test(pText)) return 'zhipu';
    if (/mistral\.ai|\bmistral\b/.test(pText)) return 'mistral';
    if (/googleapis\.com|generativelanguage|\bgemini\b/.test(pText)) return 'gemini';
    if (/meta\.ai|\bllama\b/.test(pText)) return 'meta';
    if (pText.trim() || proto) return 'custom';
    return null;
  };

  let entriesByKey = new Map();
  let allEntries = [];
  let pending = false;
  let pendingRafId = null;
  let disposed = false;
  let svgIdSeq = 0;
  let lastMenus = new Set();
  let lastTriggerSig = '';

  const normalizeEntries = (rawList) => {
    const map = new Map();
    const list = [];
    if (!Array.isArray(rawList)) return { map, list };
    const baseCounts = new Map();
    const idCounts = new Map();
    const strippedLabelCounts = new Map();
    for (const item of rawList) {
      let entry = null;
      if (Array.isArray(item) && item.length >= 2) {
        entry = { label: String(item[0] || '').trim(), id: String(item[1] || '').trim() };
      } else if (item && typeof item === 'object') {
        entry = { ...item, label: String(item.label || item.id || '').trim() };
      }
      if (!entry || !entry.label) continue;
      entry.providerBadge = typeof entry.providerBadge === 'string' ? entry.providerBadge.trim() : '';
      entry.baseLabel = typeof entry.baseLabel === 'string' && entry.baseLabel.trim()
        ? entry.baseLabel.trim()
        : stripSuffix(entry.label);
      entry.brand = resolveBrandLocal(entry);
      list.push(entry);
      const baseKey = entry.baseLabel.toLowerCase();
      if (baseKey) baseCounts.set(baseKey, (baseCounts.get(baseKey) || 0) + 1);
      const strippedKey = stripSuffix(entry.label).toLowerCase();
      if (strippedKey) strippedLabelCounts.set(strippedKey, (strippedLabelCounts.get(strippedKey) || 0) + 1);
      if (entry.id) {
        const idKey = String(entry.id).trim().toLowerCase();
        if (idKey) idCounts.set(idKey, (idCounts.get(idKey) || 0) + 1);
      }
    }
    for (const entry of list) {
      const exactKey = entry.label.toLowerCase();
      if (!map.has(exactKey)) map.set(exactKey, entry);
    }
    for (const entry of list) {
      const strippedKey = stripSuffix(entry.label).toLowerCase();
      if (strippedKey && strippedLabelCounts.get(strippedKey) === 1 && !map.has(strippedKey)) {
        map.set(strippedKey, entry);
      }
      const baseKey = entry.baseLabel.toLowerCase();
      if (baseKey && !entry.providerBadge && baseCounts.get(baseKey) === 1 && !map.has(baseKey)) {
        map.set(baseKey, entry);
      }
      if (entry.id) {
        const idKey = String(entry.id).trim().toLowerCase();
        if (idKey && !entry.providerBadge && idCounts.get(idKey) === 1 && !map.has(idKey)) {
          map.set(idKey, entry);
        }
      }
    }
    return { map, list };
  };

  const refreshLabels = (explicitList) => {
    try {
      const raw = explicitList !== undefined ? explicitList : (typeof getLabels === 'function' ? getLabels() : []);
      const parsed = normalizeEntries(raw);
      entriesByKey = parsed.map;
      allEntries = parsed.list;
      findEntryMemo.clear();
    } catch { }
  };

  const findEntry = (rawText) => {
    const clean = String(rawText || '').trim();
    if (!clean) return null;
    if (findEntryMemo.has(clean)) return findEntryMemo.get(clean);
    let result = entriesByKey.get(clean.toLowerCase()) || null;
    if (!result) {
      let cur = clean;
      for (let i = 0; i < 3; i += 1) {
        const next = stripOneSuffix(cur);
        if (!next || next === cur) break;
        const hit = entriesByKey.get(next.toLowerCase());
        if (hit) {
          result = hit;
          break;
        }
        cur = next;
      }
    }
    if (findEntryMemo.size >= 256) findEntryMemo.delete(findEntryMemo.keys().next().value);
    findEntryMemo.set(clean, result);
    return result;
  };

  const rewriteUniqueSvgIds = (rootSvg) => {
    const nodes = [];
    const walk = (node) => {
      if (!node || !node.children) return;
      for (let i = 0; i < node.children.length; i += 1) {
        const ch = node.children[i];
        if (!ch || ch.nodeType !== 1) continue;
        nodes.push(ch);
        walk(ch);
      }
    };
    walk(rootSvg);
    const idMap = new Map();
    let suffix = '';
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      const rawId = typeof el.getAttribute === 'function' ? el.getAttribute('id') : '';
      if (!rawId) continue;
      if (!suffix) {
        svgIdSeq += 1;
        suffix = `-cv-${svgIdSeq}`;
      }
      const nextId = `${rawId}${suffix}`;
      idMap.set(rawId, nextId);
      el.setAttribute('id', nextId);
    }
    if (idMap.size === 0) return;
    const urlRefRe = /url\(\s*(['"]?)#([^)'"\s]+)\1\s*\)/g;
    const replaceUrlRefs = (val) => val.replace(urlRefRe, (match, _quote, refId) => {
      const mapped = idMap.get(refId);
      return mapped ? `url(#${mapped})` : match;
    });
    const fallbackAttrs = ['fill', 'stroke', 'clip-path', 'mask', 'filter', 'href', 'xlink:href', 'style'];
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      if (el.attributes && typeof el.attributes.length === 'number') {
        const attrList = Array.from(el.attributes);
        for (let j = 0; j < attrList.length; j += 1) {
          const attr = attrList[j];
          const name = attr && attr.name;
          const val = attr && typeof attr.value === 'string' ? attr.value : '';
          if (!name || name === 'id' || !val) continue;
          let nextVal = val;
          if (val.includes('url(') && val.includes('#')) {
            nextVal = replaceUrlRefs(val);
          } else if ((name === 'href' || name === 'xlink:href') && val.charCodeAt(0) === 35) {
            const mapped = idMap.get(val.slice(1));
            if (mapped) nextVal = `#${mapped}`;
          }
          if (nextVal !== val) {
            if (attr.namespaceURI && typeof el.setAttributeNS === 'function') {
              el.setAttributeNS(attr.namespaceURI, name, nextVal);
            } else {
              el.setAttribute(name, nextVal);
            }
          }
        }
      } else if (typeof el.getAttribute === 'function') {
        for (let j = 0; j < fallbackAttrs.length; j += 1) {
          const name = fallbackAttrs[j];
          const val = el.getAttribute(name);
          if (typeof val !== 'string' || !val) continue;
          let nextVal = val;
          if (val.includes('url(') && val.includes('#')) {
            nextVal = replaceUrlRefs(val);
          } else if ((name === 'href' || name === 'xlink:href') && val.charCodeAt(0) === 35) {
            const mapped = idMap.get(val.slice(1));
            if (mapped) nextVal = `#${mapped}`;
          }
          if (nextVal !== val) el.setAttribute(name, nextVal);
        }
      }
    }
  };

  const createBrandSvg = (brand, sizePx = 14) => {
    const symbol = doc.getElementById('cv-logo-' + brand) || doc.getElementById('cv-logo-custom');
    if (!symbol) return null;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('data-cv-brand', brand);
    svg.setAttribute('data-cv-picker-icon', 'true');
    svg.setAttribute('data-icon', '');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = `width:${sizePx}px;height:${sizePx}px;flex:none;pointer-events:none;display:inline-block;vertical-align:middle;`;
    for (const attr of ['fill', 'fill-rule']) {
      if (symbol.hasAttribute(attr)) svg.setAttribute(attr, symbol.getAttribute(attr));
    }
    for (const child of symbol.children) svg.append(document.importNode(child, true));
    rewriteUniqueSvgIds(svg);
    return svg;
  };

  const ensureStylesInjected = () => {
    if (document.getElementById('cv-model-picker-native-style')) return;
    const style = document.createElement('style');
    style.id = 'cv-model-picker-native-style';
    style.textContent = `
      svg[data-cv-brand] + [data-testid="model-selector-effort-group"],
      svg[data-cv-brand] + [data-testid="model-selector-row-label-text"] {
        flex: 1 1 auto;
        min-width: 0;
        text-align: left;
      }
      .cv-inline-effort-bar {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        margin-left: auto;
        padding: 2px;
        border-radius: 6px;
        background: rgba(127, 127, 127, 0.14);
        flex: none;
      }
      .cv-inline-effort-pill {
        appearance: none;
        border: 0;
        background: transparent;
        color: inherit;
        opacity: 0.72;
        font-size: 10px;
        line-height: 1;
        padding: 3px 5px;
        border-radius: 4px;
        cursor: pointer;
        font-family: inherit;
        transition: background-color 140ms cubic-bezier(0.23, 1, 0.32, 1), opacity 140ms ease, transform 120ms ease;
      }
      .cv-inline-effort-pill:hover {
        opacity: 1;
        background: rgba(127, 127, 127, 0.2);
      }
      .cv-inline-effort-pill:active {
        transform: scale(0.95);
      }
      .cv-inline-effort-pill.is-active {
        opacity: 1;
        font-weight: 600;
        background: rgba(59, 130, 246, 0.22);
        color: #60a5fa;
      }
      .cv-provider-tag-pill {
        display: inline-flex;
        align-items: center;
        margin-left: 6px;
        padding: 1px 5px;
        border-radius: 4px;
        border: 1px solid rgba(127, 127, 127, 0.28);
        background: rgba(127, 127, 127, 0.12);
        color: inherit;
        opacity: 0.78;
        font-size: 10px;
        font-weight: 500;
        line-height: 1.35;
        vertical-align: middle;
        white-space: nowrap;
        pointer-events: none;
        flex: none;
      }
      .cv-picker-ext-footer {
        padding: 4px 0 0;
        margin-top: 2px;
        border-top: 1px solid var(--border, rgba(127, 127, 127, 0.16));
        color: inherit;
        box-sizing: border-box;
      }
      .cv-picker-ext-btn {
        appearance: none;
        box-sizing: border-box;
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 6px 8px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        font-size: 13px;
        font-weight: 400;
        line-height: 1.35;
        cursor: pointer;
        font-family: inherit;
        text-align: left;
        transition: background-color 140ms ease, transform 120ms cubic-bezier(0.23, 1, 0.32, 1);
      }
      @media (hover: hover) and (pointer: fine) {
        .cv-picker-ext-btn:hover {
          background: rgba(127, 127, 127, 0.12);
        }
      }
      .cv-picker-ext-btn:active {
        transform: scale(0.985);
      }
      .cv-picker-ext-btn:focus-visible {
        outline: 1.5px solid currentColor;
        outline-offset: -1.5px;
      }
      .cv-picker-ext-footer-left {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1 1 auto;
      }
      .cv-picker-ext-footer-label {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font: inherit;
        letter-spacing: inherit;
        color: inherit;
      }
      .cv-picker-ext-robot-icon {
        width: 15px;
        height: 15px;
        flex: none;
        opacity: 0.72;
        display: block;
      }
      .cv-picker-ext-footer-right {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: none;
        margin-left: auto;
        color: inherit;
      }
      .cv-picker-ext-chevron {
        width: 14px;
        height: 14px;
        flex: none;
        display: block;
        opacity: 0.56;
      }
      @media (prefers-reduced-motion: reduce) {
        .cv-picker-ext-btn {
          transition: background-color 120ms ease;
        }
        .cv-picker-ext-btn:active {
          transform: none;
        }
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  };

  const resolveFooterCopy = () => {
    if (typeof opts.getFooterCopy === 'function') {
      try {
        const c = opts.getFooterCopy();
        if (c && c.label) return { label: String(c.label).trim() };
      } catch { }
    }
    const lang = String(
      document.documentElement.getAttribute('data-panel-lang') ||
      document.documentElement.lang ||
      'en'
    ).toLowerCase();
    const isZhTw = lang.startsWith('zh-tw') || lang.startsWith('zh-hk');
    const isZh = lang.startsWith('zh');
    const isJa = lang.startsWith('ja');
    const isKo = lang.startsWith('ko');
    if (isZhTw) return { label: '模型提供方' };
    if (isZh) return { label: '模型提供方' };
    if (isJa) return { label: 'モデルプロバイダー' };
    if (isKo) return { label: '모델 제공자' };
    return { label: 'Model Providers' };
  };

  const effortShortLabels = {
    none: 'Off',
    minimal: 'Min',
    low: 'Low',
    medium: 'Med',
    high: 'High',
    xhigh: 'XHi',
    max: 'Max'
  };

  const mountInlineEffortBar = (row, entry) => {
    const existing = row.querySelector('[data-cv-inline-effort-bar="true"]');
    const shouldMount = Boolean(
      entry &&
      !entry.grouped &&
      entry.supportsEffort &&
      entry.slot != null &&
      row.matches('[data-testid="model-selector-item"]') &&
      !row.matches('[data-testid="model-selector-effort-group-row"]')
    );
    if (!shouldMount) {
      if (existing) existing.remove();
      return;
    }
    const choices = Array.isArray(entry.quickLevels) && entry.quickLevels.length >= 2
      ? entry.quickLevels
      : ['none', 'low', 'medium', 'high', 'max'];
    const curEffort = String(entry.effort || 'high').toLowerCase();
    if (existing && existing.dataset.cvSlot === String(entry.slot)) {
      existing._cvEntry = entry;
      if (existing._cvInFlight > 0) {
        return;
      }
      if (existing.dataset.cvEffort === curEffort) {
        if (typeof existing._cvSyncConfirmed === 'function') {
          existing._cvSyncConfirmed(curEffort);
        }
        return;
      }
    }
    if (existing) existing.remove();

    const bar = document.createElement('div');
    bar.className = 'cv-inline-effort-bar';
    bar.setAttribute('data-cv-inline-effort-bar', 'true');
    bar.dataset.cvSlot = String(entry.slot);
    bar.dataset.cvEffort = curEffort;
    bar.dataset.cvConfirmedEffort = curEffort;
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Thinking effort');
    bar._cvEntry = entry;
    bar._cvInFlight = 0;

    let activeEffort = curEffort;
    let confirmedEffort = curEffort;
    let saveSeq = 0;

    const syncSlotEffort = (slotVal, nextEffort) => {
      if (bar._cvEntry) bar._cvEntry.effort = nextEffort;
      for (let i = 0; i < allEntries.length; i += 1) {
        const item = allEntries[i];
        if (item && String(item.slot) === String(slotVal)) {
          item.effort = nextEffort;
        }
      }
    };

    const applyEffortSelection = (nextEffort) => {
      const targetEntry = bar._cvEntry || entry;
      activeEffort = nextEffort;
      syncSlotEffort(targetEntry.slot, nextEffort);
      bar.dataset.cvEffort = nextEffort;
      for (const sibling of bar.querySelectorAll('.cv-inline-effort-pill')) {
        const isActive = sibling.dataset.cvEffortLevel === nextEffort;
        sibling.classList.toggle('is-active', isActive);
        sibling.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
    };

    bar._cvSyncConfirmed = (nextConfirmed) => {
      confirmedEffort = nextConfirmed;
      activeEffort = nextConfirmed;
      bar.dataset.cvConfirmedEffort = nextConfirmed;
    };

    for (const lvl of choices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isInitActive = lvl === curEffort;
      btn.className = 'cv-inline-effort-pill' + (isInitActive ? ' is-active' : '');
      btn.dataset.cvEffortLevel = lvl;
      btn.setAttribute('aria-pressed', isInitActive ? 'true' : 'false');
      btn.textContent = effortShortLabels[lvl] || lvl;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        const targetEntry = bar._cvEntry || entry;
        const currentEffort = String(activeEffort || bar.dataset.cvEffort || targetEntry.effort || curEffort).toLowerCase();
        if (lvl === currentEffort) return;
        const reqSeq = ++saveSeq;
        bar._cvInFlight += 1;
        applyEffortSelection(lvl);
        const finishInFlight = () => {
          bar._cvInFlight = Math.max(0, bar._cvInFlight - 1);
        };
        const rollback = () => {
          if (reqSeq !== saveSeq) return;
          applyEffortSelection(confirmedEffort);
        };
        const handleSaveResult = (res) => {
          if (res && typeof res === 'object' && res.ok === false) {
            rollback();
            return;
          }
          if (reqSeq === saveSeq) {
            confirmedEffort = lvl;
            bar.dataset.cvConfirmedEffort = lvl;
            applyEffortSelection(lvl);
            try {
              const latestEntry = bar._cvEntry || entry;
              window.dispatchEvent(new CustomEvent('cv:quick-effort-changed', { detail: { slot: latestEntry.slot, effort: lvl, id: latestEntry.id } }));
            } catch { }
          }
        };
        try {
          let saveOutcome;
          if (typeof opts.onQuickEffort === 'function') {
            saveOutcome = opts.onQuickEffort({ slot: targetEntry.slot, effort: lvl, id: targetEntry.id });
          } else if (window.contextMeterAPI && typeof window.contextMeterAPI.customModels === 'function') {
            saveOutcome = window.contextMeterAPI.customModels({ saveQuickEffort: { slot: targetEntry.slot, effort: lvl } });
          }
          if (saveOutcome && typeof saveOutcome.then === 'function') {
            saveOutcome.then(
              (res) => { finishInFlight(); handleSaveResult(res); },
              () => { finishInFlight(); rollback(); }
            );
          } else {
            finishInFlight();
            handleSaveResult(saveOutcome);
          }
        } catch {
          finishInFlight();
          rollback();
        }
      });
      bar.appendChild(btn);
    }
    row.appendChild(bar);
  };

  const readNameTextWithoutProviderPill = (nameEl) => {
    if (!nameEl) return '';
    const nodes = nameEl.childNodes;
    if (!nodes || nodes.length === 0) {
      return String(nameEl.textContent || '').trim();
    }
    let out = '';
    for (let i = 0; i < nodes.length; i += 1) {
      const ch = nodes[i];
      if (!ch) continue;
      if (ch.nodeType === 1 && typeof ch.hasAttribute === 'function' && ch.hasAttribute('data-cv-provider-badge')) {
        continue;
      }
      if (ch.nodeType === 1 && typeof ch.hasAttribute === 'function' && (ch.hasAttribute('data-cv-brand') || ch.hasAttribute('data-cv-inline-effort-bar'))) {
        continue;
      }
      out += ch.textContent || '';
    }
    return out.trim();
  };

  const splitProviderBadgeText = (rawText, badge) => {
    const clean = String(rawText || '').trim();
    const cleanBadge = String(badge || '').trim();
    if (!clean || !cleanBadge) return null;
    const sep = ` \u00b7 ${cleanBadge}`;
    const lowClean = clean.toLowerCase();
    const lowSep = sep.toLowerCase();
    if (lowClean.endsWith(lowSep)) {
      const mainText = clean.slice(0, clean.length - sep.length).trim();
      return mainText ? { mainText } : null;
    }
    const stripped = stripOneSuffix(clean);
    if (stripped && stripped !== clean && stripped.toLowerCase().endsWith(lowSep)) {
      const suffixTail = clean.slice(stripped.length).trim();
      const baseMain = stripped.slice(0, stripped.length - sep.length).trim();
      if (baseMain) {
        return { mainText: suffixTail ? `${baseMain} ${suffixTail}` : baseMain };
      }
    }
    return null;
  };

  const clearProviderBadge = (row, nameEl) => {
    const pill = (nameEl && nameEl.querySelector?.('[data-cv-provider-badge]')) || row?.querySelector?.('[data-cv-provider-badge]');
    if (pill) pill.remove();
    if (nameEl && nameEl.dataset) {
      delete nameEl.dataset.cvProviderBadge;
      delete nameEl.dataset.cvRenderedMain;
    }
    if (row && row.dataset) {
      delete row.dataset.cvMatchedLabel;
    }
  };

  const mountProviderBadge = (row, nameEl, entry) => {
    if (!row || !nameEl) return;
    const badge = entry && typeof entry.providerBadge === 'string' ? entry.providerBadge.trim() : '';
    if (!badge) {
      clearProviderBadge(row, nameEl);
      return;
    }
    const existingPill = nameEl.querySelector?.('[data-cv-provider-badge]') || row.querySelector?.('[data-cv-provider-badge]');
    const liveText = readNameTextWithoutProviderPill(nameEl);
    if (
      existingPill &&
      nameEl.dataset?.cvProviderBadge === badge &&
      row.dataset?.cvMatchedLabel === entry.label &&
      existingPill.getAttribute?.('data-cv-provider-badge') === badge &&
      existingPill.textContent === badge &&
      liveText === (nameEl.dataset?.cvRenderedMain || '')
    ) {
      return;
    }

    const split = splitProviderBadgeText(liveText, badge);
    if (!split) {
      if (existingPill && nameEl.dataset?.cvProviderBadge === badge && liveText === (nameEl.dataset?.cvRenderedMain || '')) {
        if (row.dataset) row.dataset.cvMatchedLabel = entry.label;
        return;
      }
      clearProviderBadge(row, nameEl);
      return;
    }

    if (existingPill) existingPill.remove();

    let updatedTextNode = false;
    const childNodes = nameEl.childNodes || [];
    for (let i = 0; i < childNodes.length; i += 1) {
      const ch = childNodes[i];
      if (ch && ch.nodeType === 3 && splitProviderBadgeText(ch.textContent, badge)) {
        ch.textContent = split.mainText;
        updatedTextNode = true;
        break;
      }
    }
    if (!updatedTextNode) {
      if (nameEl === row) {
        return;
      }
      nameEl.textContent = '';
      if (typeof document.createTextNode === 'function') {
        nameEl.appendChild(document.createTextNode(split.mainText));
      } else {
        const textSpan = document.createElement('span');
        textSpan.textContent = split.mainText;
        nameEl.appendChild(textSpan);
      }
    }

    const pill = document.createElement('span');
    pill.className = 'cv-provider-tag-pill';
    pill.setAttribute('data-cv-provider-badge', badge);
    pill.textContent = badge;
    nameEl.appendChild(pill);
    if (nameEl.dataset) {
      nameEl.dataset.cvProviderBadge = badge;
      nameEl.dataset.cvRenderedMain = split.mainText;
    }
    if (row.dataset) {
      row.dataset.cvMatchedLabel = entry.label;
    }
  };

  const getSafeComputedStyle = (el) => {
    if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return null;
    try { return window.getComputedStyle(el); } catch { return null; }
  };

  const readEffectiveOpacity = (el, stopAt) => {
    let prod = 1;
    let cur = el;
    let hops = 0;
    while (cur && cur !== stopAt && cur.nodeType === 1 && hops < 5) {
      const cs = getSafeComputedStyle(cur);
      const op = cs ? Number.parseFloat(cs.opacity) : NaN;
      if (Number.isFinite(op)) prod *= Math.max(0, Math.min(1, op));
      cur = cur.parentElement;
      hops += 1;
    }
    return prod;
  };

  const readSvgStrokeWidth = (svgEl) => {
    if (!svgEl) return '';
    const shape = svgEl.querySelector?.('path, polyline, line, rect, circle') || svgEl;
    const shapeAttr = shape?.getAttribute?.('stroke-width') || svgEl.getAttribute?.('stroke-width') || '';
    if (shapeAttr && Number.isFinite(Number.parseFloat(shapeAttr))) return String(shapeAttr).trim();
    const cs = getSafeComputedStyle(shape) || getSafeComputedStyle(svgEl);
    const sw = cs?.strokeWidth || '';
    if (sw && sw !== '0px' && Number.isFinite(Number.parseFloat(sw))) return String(sw).trim();
    return '';
  };

  const readSvgBoxPx = (svgEl, minPx = 10, maxPx = 20) => {
    if (!svgEl) return null;
    const cs = getSafeComputedStyle(svgEl);
    const rect = typeof svgEl.getBoundingClientRect === 'function' ? svgEl.getBoundingClientRect() : null;
    const w = (rect && rect.width > 0 ? rect.width : Number.parseFloat(cs?.width || svgEl.getAttribute?.('width') || ''));
    const h = (rect && rect.height > 0 ? rect.height : Number.parseFloat(cs?.height || svgEl.getAttribute?.('height') || ''));
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    return {
      width: Math.max(minPx, Math.min(maxPx, Math.round(w * 10) / 10)),
      height: Math.max(minPx, Math.min(maxPx, Math.round(h * 10) / 10))
    };
  };

  const findTrailingChevronSvg = (rowEl) => {
    if (!rowEl || typeof rowEl.querySelectorAll !== 'function') return null;
    const svgs = Array.from(rowEl.querySelectorAll('svg') || []).filter((s) => !s.hasAttribute('data-cv-brand'));
    if (!svgs.length) return null;
    if (svgs.length >= 2) return svgs[svgs.length - 1];
    const only = svgs[0];
    const rowRect = typeof rowEl.getBoundingClientRect === 'function' ? rowEl.getBoundingClientRect() : null;
    const svgRect = typeof only.getBoundingClientRect === 'function' ? only.getBoundingClientRect() : null;
    if (rowRect && svgRect && rowRect.width > 0 && svgRect.width > 0) {
      if (svgRect.left >= rowRect.left + rowRect.width * 0.5) return only;
    }
    const cls = String(only.getAttribute?.('class') || '');
    if (/chevron|arrow|right/i.test(cls)) return only;
    const parentCls = String(only.parentElement?.className || '');
    if (/right|end|ml-auto|chevron/i.test(parentCls)) return only;
    return null;
  };

  const findLeadingIconSvg = (rowEl, chevronSvg) => {
    if (!rowEl || typeof rowEl.querySelectorAll !== 'function') return null;
    const svgs = Array.from(rowEl.querySelectorAll('svg') || []).filter((s) => s !== chevronSvg && !s.hasAttribute('data-cv-brand'));
    if (!svgs.length) return null;
    const first = svgs[0];
    const rowRect = typeof rowEl.getBoundingClientRect === 'function' ? rowEl.getBoundingClientRect() : null;
    const svgRect = typeof first.getBoundingClientRect === 'function' ? first.getBoundingClientRect() : null;
    if (rowRect && svgRect && rowRect.width > 0 && svgRect.width > 0) {
      if (svgRect.left <= rowRect.left + rowRect.width * 0.45) return first;
    }
    return first;
  };

  const syncFooterNativeAlignment = (footer, cfgBtn, footerHost, menu, planFooter) => {
    if (!footer || !cfgBtn) return;
    const isNotOwn = (el) => Boolean(el && !el.closest?.('[data-cv-external-models-footer="true"]'));
    const hasPlanFooter = Boolean(planFooter && isNotOwn(planFooter));

    let refRow = null;
    if (hasPlanFooter) {
      refRow = planFooter.querySelector?.('button, a, [role="menuitem"]') || planFooter;
    }
    const searchRoot = menu || footerHost;
    if (!refRow && searchRoot && typeof searchRoot.querySelectorAll === 'function') {
      const candidates = [
        ...Array.from(searchRoot.querySelectorAll('[data-testid="model-selector-effort-group-row"]') || []),
        ...Array.from(searchRoot.querySelectorAll('[data-testid="model-selector-item"]') || []),
        ...Array.from(searchRoot.querySelectorAll('[role="menuitem"], [role="menuitemradio"], [role="option"]') || [])
      ];
      refRow = candidates.find(isNotOwn) || null;
    }
    if (!refRow) return;

    const refTextEl = (
      refRow.querySelector?.('[data-testid="model-selector-row-label-text"], [data-testid="model-selector-effort-group"]')
      || Array.from(refRow.querySelectorAll?.('span, div, p') || []).find((n) => {
        if (!n || n.querySelector?.('svg, button')) return false;
        const txt = String(n.textContent || '').trim();
        return txt.length > 0 && !/^[›>▸▾✓]$/.test(txt);
      })
      || refRow
    );
    const leftWrap = cfgBtn.querySelector?.('.cv-picker-ext-footer-left');
    const robotSvg = cfgBtn.querySelector?.('.cv-picker-ext-robot-icon');
    const chevronSvg = cfgBtn.querySelector?.('.cv-picker-ext-chevron');
    const chevPath = chevronSvg ? chevronSvg.querySelector?.('path') : null;
    const rightWrap = cfgBtn.querySelector?.('.cv-picker-ext-footer-right');
    const refLeftContainer = (refTextEl && refTextEl !== refRow && refTextEl.parentElement && refTextEl.parentElement !== refRow)
      ? refTextEl.parentElement
      : refRow;

    const refRowCs = getSafeComputedStyle(refRow);
    const refTextCs = getSafeComputedStyle(refTextEl) || refRowCs;
    const textMetrics = refTextCs ? {
      fontFamily: refTextCs.fontFamily || '',
      fontSize: refTextCs.fontSize || '',
      fontWeight: refTextCs.fontWeight || '',
      lineHeight: refTextCs.lineHeight && refTextCs.lineHeight !== 'normal' ? refTextCs.lineHeight : '',
      letterSpacing: refTextCs.letterSpacing || '',
      color: refTextCs.color || ''
    } : null;

    let rowMetrics = null;
    if (refRowCs) {
      let resolvedMinHeight = '';
      const minH = refRowCs.minHeight;
      if (minH && minH !== '0px' && minH !== 'auto') {
        resolvedMinHeight = minH;
      } else if (typeof refRow.getBoundingClientRect === 'function') {
        const rr = refRow.getBoundingClientRect();
        if (rr && rr.height >= 24 && rr.height <= 48) {
          resolvedMinHeight = `${Math.round(rr.height)}px`;
        }
      }
      rowMetrics = {
        paddingTop: refRowCs.paddingTop || '',
        paddingBottom: refRowCs.paddingBottom || '',
        paddingLeft: refRowCs.paddingLeft || '',
        paddingRight: refRowCs.paddingRight || '',
        borderRadius: refRowCs.borderRadius || '',
        minHeight: resolvedMinHeight
      };
    }

    let planFooterMetrics = null;
    if (hasPlanFooter) {
      const pfCs = getSafeComputedStyle(planFooter);
      if (pfCs) {
        const pfBorderCol = pfCs.borderTopColor;
        const pfBorderW = Number.parseFloat(pfCs.borderTopWidth || '0');
        planFooterMetrics = {
          paddingLeft: refRow !== planFooter ? (pfCs.paddingLeft || '0px') : '0px',
          paddingRight: refRow !== planFooter ? (pfCs.paddingRight || '0px') : '0px',
          borderTopColor: (pfBorderW > 0 && pfBorderCol && pfBorderCol !== 'rgba(0, 0, 0, 0)' && pfBorderCol !== 'transparent') ? pfBorderCol : '',
          paddingBottom: pfCs.paddingBottom || '2px'
        };
      }
    }

    const refGapCs = getSafeComputedStyle(refLeftContainer) || refRowCs;
    const rawGap = String(refGapCs?.columnGap || refGapCs?.gap || '').trim();
    const resolvedLeftGap = (leftWrap && rawGap && rawGap !== 'normal' && rawGap !== '0px') ? rawGap : '';

    let refChevronSvg = findTrailingChevronSvg(refRow);
    if (!refChevronSvg && hasPlanFooter && planFooter !== refRow) {
      refChevronSvg = findTrailingChevronSvg(planFooter);
    }
    if (!refChevronSvg && searchRoot && typeof searchRoot.querySelectorAll === 'function') {
      const effortRows = Array.from(searchRoot.querySelectorAll('[data-testid="model-selector-effort-group-row"], [role="menuitem"]') || []).filter(isNotOwn);
      for (const er of effortRows) {
        const hit = findTrailingChevronSvg(er);
        if (hit) { refChevronSvg = hit; break; }
      }
    }

    const refLeftSvg = findLeadingIconSvg(refRow, refChevronSvg);
    let robotMetrics = null;
    if (robotSvg) {
      const leftBox = readSvgBoxPx(refLeftSvg, 12, 18);
      let widthPx = '';
      let heightPx = '';
      if (leftBox) {
        widthPx = `${leftBox.width}px`;
        heightPx = `${leftBox.height}px`;
      } else if (textMetrics && textMetrics.fontSize) {
        const fs = Number.parseFloat(textMetrics.fontSize);
        if (Number.isFinite(fs) && fs >= 10 && fs <= 18) {
          const matchedPx = Math.max(13, Math.min(16, Math.round(fs + 1)));
          widthPx = `${matchedPx}px`;
          heightPx = `${matchedPx}px`;
        }
      }
      let strokeWidth = '';
      let color = '';
      let opacity = '';
      if (refLeftSvg) {
        strokeWidth = readSvgStrokeWidth(refLeftSvg);
        const lCs = getSafeComputedStyle(refLeftSvg);
        color = ((lCs?.stroke && lCs.stroke !== 'none' && lCs.stroke !== 'rgba(0, 0, 0, 0)') ? lCs.stroke : lCs?.color) || '';
        opacity = String(Math.round(readEffectiveOpacity(refLeftSvg, refRow) * 100) / 100);
      }
      robotMetrics = { widthPx, heightPx, strokeWidth, color, opacity };
    }

    let chevronMetrics = null;
    if (chevronSvg) {
      let widthPx = '';
      let heightPx = '';
      let strokeWidth = '';
      let color = '';
      let opacity = '';
      if (refChevronSvg) {
        const chevBox = readSvgBoxPx(refChevronSvg, 10, 18);
        if (chevBox) {
          widthPx = `${chevBox.width}px`;
          heightPx = `${chevBox.height}px`;
        }
        strokeWidth = readSvgStrokeWidth(refChevronSvg);
        const cCs = getSafeComputedStyle(refChevronSvg);
        const cShape = refChevronSvg.querySelector?.('path, polyline, line');
        const cShapeCs = cShape ? getSafeComputedStyle(cShape) : null;
        color = ((cShapeCs?.stroke && cShapeCs.stroke !== 'none' && cShapeCs.stroke !== 'rgba(0, 0, 0, 0)')
          ? cShapeCs.stroke
          : ((cCs?.stroke && cCs.stroke !== 'none' && cCs.stroke !== 'rgba(0, 0, 0, 0)') ? cCs.stroke : cCs?.color)) || '';
        opacity = String(Math.round(readEffectiveOpacity(refChevronSvg, refRow) * 100) / 100);
      } else {
        const fallbackRight = refRow.querySelector?.('.row-right, [data-testid*="chevron"], [aria-hidden="true"]');
        if (fallbackRight && fallbackRight !== refTextEl) {
          const frCs = getSafeComputedStyle(fallbackRight);
          color = frCs?.color || '';
          opacity = String(Math.round(readEffectiveOpacity(fallbackRight, refRow) * 100) / 100);
        }
      }
      chevronMetrics = { widthPx, heightPx, strokeWidth, color, opacity };
    }

    if (textMetrics) {
      if (textMetrics.fontFamily) cfgBtn.style.fontFamily = textMetrics.fontFamily;
      if (textMetrics.fontSize) cfgBtn.style.fontSize = textMetrics.fontSize;
      if (textMetrics.fontWeight) cfgBtn.style.fontWeight = textMetrics.fontWeight;
      if (textMetrics.lineHeight) cfgBtn.style.lineHeight = textMetrics.lineHeight;
      if (textMetrics.letterSpacing) cfgBtn.style.letterSpacing = textMetrics.letterSpacing;
      if (textMetrics.color) cfgBtn.style.color = textMetrics.color;
    }

    if (rowMetrics) {
      if (rowMetrics.paddingTop) cfgBtn.style.paddingTop = rowMetrics.paddingTop;
      if (rowMetrics.paddingBottom) cfgBtn.style.paddingBottom = rowMetrics.paddingBottom;
      if (rowMetrics.paddingLeft) cfgBtn.style.paddingLeft = rowMetrics.paddingLeft;
      if (rowMetrics.paddingRight) cfgBtn.style.paddingRight = rowMetrics.paddingRight;
      if (rowMetrics.borderRadius) cfgBtn.style.borderRadius = rowMetrics.borderRadius;
      if (rowMetrics.minHeight) cfgBtn.style.minHeight = rowMetrics.minHeight;
    }

    if (planFooterMetrics) {
      footer.style.paddingLeft = planFooterMetrics.paddingLeft;
      footer.style.paddingRight = planFooterMetrics.paddingRight;
      if (planFooterMetrics.borderTopColor) {
        footer.style.borderTopColor = planFooterMetrics.borderTopColor;
      }
      footer.style.marginTop = '0px';
      footer.style.paddingTop = '2px';
      footer.style.paddingBottom = planFooterMetrics.paddingBottom;
    }

    if (leftWrap && resolvedLeftGap) {
      leftWrap.style.gap = resolvedLeftGap;
    }

    if (robotSvg && robotMetrics) {
      if (robotMetrics.widthPx) robotSvg.style.width = robotMetrics.widthPx;
      if (robotMetrics.heightPx) robotSvg.style.height = robotMetrics.heightPx;
      if (robotMetrics.strokeWidth) robotSvg.setAttribute('stroke-width', robotMetrics.strokeWidth);
      if (robotMetrics.color) robotSvg.style.color = robotMetrics.color;
      if (robotMetrics.opacity) robotSvg.style.opacity = robotMetrics.opacity;
    }

    if (chevronSvg && chevronMetrics) {
      if (rightWrap) rightWrap.style.opacity = '1';
      if (chevronMetrics.widthPx) chevronSvg.style.width = chevronMetrics.widthPx;
      if (chevronMetrics.heightPx) chevronSvg.style.height = chevronMetrics.heightPx;
      if (chevronMetrics.strokeWidth) {
        chevronSvg.setAttribute('stroke-width', chevronMetrics.strokeWidth);
        if (chevPath) chevPath.setAttribute('stroke-width', chevronMetrics.strokeWidth);
      }
      if (chevronMetrics.color) chevronSvg.style.color = chevronMetrics.color;
      if (chevronMetrics.opacity) chevronSvg.style.opacity = chevronMetrics.opacity;
    }
  };

  const resolveFooterHost = (menu) => {
    if (!menu) return null;
    const panelContainer = typeof menu.closest === 'function'
      ? menu.closest('[data-testid="model-selector-panel"], [data-testid="model-selector-menu"]')
      : null;
    return panelContainer || (
      menu.matches('[data-testid="model-selector-list"], [data-testid="model-selector-scroll-container"]')
        ? (menu.parentElement || menu)
        : menu
    );
  };

  const mountMenuFooter = (menu) => {
    if (!menu) return;
    const footerHost = resolveFooterHost(menu);
    if (!footerHost) return;
    const planFooter = footerHost.querySelector('[data-testid="model-selector-plan-footer"]')
      || (menu !== footerHost ? menu.querySelector('[data-testid="model-selector-plan-footer"]') : null);
    let footer = footerHost.querySelector('[data-cv-external-models-footer="true"]');
    const copy = resolveFooterCopy();
    const hasOpenCb = typeof opts.onOpenSettings === 'function' ? '1' : '0';
    const sig = `${copy.label}|chevron-only|v2|cb:${hasOpenCb}`;
    const needCreate = !footer || footer.dataset.cvFooterSig !== sig;

    if (needCreate) {
      if (footer) footer.remove();
      footer = document.createElement('div');
      footer.className = 'cv-picker-ext-footer';
      footer.setAttribute('data-cv-external-models-footer', 'true');
      footer.dataset.cvFooterSig = sig;

      const cfgBtn = document.createElement('button');
      cfgBtn.type = 'button';
      cfgBtn.setAttribute('role', 'menuitem');
      cfgBtn.className = 'cv-picker-ext-btn';
      cfgBtn.setAttribute('data-testid', 'cv-open-external-models-btn');

      const left = document.createElement('span');
      left.className = 'cv-picker-ext-footer-left';
      left.innerHTML = '<svg class="cv-picker-ext-robot-icon" xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="8" width="15" height="11.2" rx="3.2"/><path d="M12 8V5.4"/><circle cx="12" cy="3.9" r="1.4"/><path d="M2.5 13.6h2M19.5 13.6h2M9.5 12.5v2.2M14.5 12.5v2.2"/></svg>';

      const lbl = document.createElement('span');
      lbl.className = 'cv-picker-ext-footer-label';
      lbl.textContent = copy.label;
      left.appendChild(lbl);

      const right = document.createElement('span');
      right.className = 'cv-picker-ext-footer-right';
      right.setAttribute('aria-hidden', 'true');
      right.innerHTML = '<svg class="cv-picker-ext-chevron" xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5L10.5 8 6 12.5"/></svg>';

      cfgBtn.appendChild(left);
      cfgBtn.appendChild(right);

      cfgBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        try {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
        } catch { }
        try {
          if (typeof opts.onOpenSettings === 'function') {
            opts.onOpenSettings();
          } else {
            try { document.dispatchEvent(new CustomEvent('cv:open-external-models-settings', { bubbles: true })); } catch { }
            try { window.dispatchEvent(new CustomEvent('cv:open-external-models-settings')); } catch { }
          }
        } catch { }
      });

      footer.appendChild(cfgBtn);
    }

    if (planFooter && planFooter.parentElement === footerHost) {
      if (planFooter.nextElementSibling !== footer) {
        if (typeof planFooter.after === 'function') planFooter.after(footer);
        else footerHost.insertBefore(footer, planFooter.nextSibling || null);
      }
    } else if (footer.parentElement !== footerHost || footerHost.lastElementChild !== footer) {
      footerHost.appendChild(footer);
    }

    const activeBtn = footer.querySelector('[data-testid="cv-open-external-models-btn"]');
    syncFooterNativeAlignment(footer, activeBtn, footerHost, menu, planFooter);
  };

  const AUTO_MENU_REFRESH_COOLDOWN_MS = 5000;
  const menuLastRefreshAt = new WeakMap();
  const autoMenuRefreshTimers = new Set();

  function scheduleMissingCustomModelsRefresh(openMenuRoot, allowGlobalFallback = true) {
    if (!openMenuRoot || !allEntries.length) return;
    if (openMenuRoot.dataset?.cvAutoRefreshed === '1') return;
    if (
      openMenuRoot.querySelector?.('[data-testid="model-selector-loading"]') ||
      openMenuRoot.querySelector?.('[data-testid="model-selector-header-refresh"][aria-busy="true"], [data-testid="model-selector-refresh"][aria-busy="true"]')
    ) {
      return;
    }
    const nativeRowCount = openMenuRoot.querySelectorAll?.(
      '[data-testid="model-selector-item"], [data-testid="model-selector-effort-group-row"], [data-testid="model-selector-picker-row"], [role="menuitemradio"]'
    )?.length || 0;
    if (nativeRowCount === 0) return;

    const now = Date.now();
    const prevAt = menuLastRefreshAt.get(openMenuRoot) || 0;
    if ((now - prevAt) < AUTO_MENU_REFRESH_COOLDOWN_MS) return;
    const refreshBtn = openMenuRoot.querySelector?.(
      '[data-testid="model-selector-header-refresh"]:not([disabled]):not([aria-busy="true"]), [data-testid="model-selector-refresh"]:not([disabled]):not([aria-busy="true"])'
    ) || (allowGlobalFallback ? document.querySelector?.(
      '[data-testid="model-selector-header-refresh"]:not([disabled]):not([aria-busy="true"])'
    ) : null);
    if (!refreshBtn || typeof refreshBtn.click !== 'function') return;

    if (openMenuRoot.dataset) openMenuRoot.dataset.cvAutoRefreshed = '1';
    menuLastRefreshAt.set(openMenuRoot, now);
    try {
      window.dispatchEvent(new CustomEvent('cv:ensure-custom-models-bound'));
    } catch { }
    const timer = setTimeout(() => {
      autoMenuRefreshTimers.delete(timer);
      if (disposed) return;
      try {
        if (!openMenuRoot.isConnected || !refreshBtn.isConnected) return;
        if (refreshBtn.disabled || refreshBtn.getAttribute?.('aria-busy') === 'true') return;
        const alreadyAppeared = Array.from(
          openMenuRoot.querySelectorAll?.(
            '[data-testid="model-selector-item"], [data-testid="model-selector-effort-group-row"], [data-testid="model-selector-picker-row"], [data-testid="model-selector-custom-item"]'
          ) || []
        ).some((r) => Boolean(findEntry(r.dataset?.cvMatchedLabel || r.dataset?.modelBase || r.dataset?.modelLabel || r.textContent)));
        if (!alreadyAppeared) {
          refreshBtn.click();
        }
      } catch { }
    }, 80);
    autoMenuRefreshTimers.add(timer);
  }

  const MODEL_SELECTOR_TRIGGER_SEL = '[data-testid="model-selector-trigger"]';
  const MODEL_SELECTOR_EXPLICIT_CONTAINER_SEL = [
    '[data-testid="model-selector-panel"]',
    '[data-testid="model-selector-menu"]',
    '[data-testid="model-selector-list"]',
    '[data-testid="model-selector-scroll-container"]'
  ].join(',');
  const MODEL_SELECTOR_EXPLICIT_ROW_SEL = [
    '[data-testid="model-selector-item"]',
    '[data-testid="model-selector-effort-group-row"]',
    '[data-testid="model-selector-picker-row"]',
    '[data-testid="model-selector-custom-item"]'
  ].join(',');
  const MODEL_SELECTOR_MUTATION_SEL = [
    MODEL_SELECTOR_TRIGGER_SEL,
    '[data-testid="model-selector-trigger-label"]',
    MODEL_SELECTOR_EXPLICIT_CONTAINER_SEL,
    MODEL_SELECTOR_EXPLICIT_ROW_SEL,
    '[data-testid="model-selector-effort-group"]',
    '[data-testid="model-selector-plan-footer"]',
    '[data-testid="model-selector-loading"]'
  ].join(',');
  const EXCLUDED_MENU_SEL = [
    '[role="menubar"]',
    '.menubar',
    '.menubar-menu-button',
    '.menubar-menu-items-holder',
    '.monaco-menubar',
    '.monaco-menu-container',
    '.titlebar-container',
    '.part.titlebar',
    '.context-view',
    '.ctx-ext-center',
    '#ag-context-meter'
  ].join(',');
  const GENERIC_MENU_ITEM_SEL = '[role="menuitem"], [role="menuitemradio"], [role="option"]';
  const GENERIC_MENU_CONTAINER_SEL = '[role="menu"], [role="listbox"]';

  const hasExcludedPluginAttrOrId = (node) => {
    if (!node || node.nodeType !== 1) return false;
    const id = typeof node.getAttribute === 'function' ? String(node.getAttribute('id') || '') : String(node.id || '');
    if (id && (id.startsWith('ag-cm-') || id.startsWith('ag-v2-mtb-') || id === 'ag-context-meter')) {
      return true;
    }
    if (node.attributes && typeof node.attributes.length === 'number') {
      for (let i = 0; i < node.attributes.length; i += 1) {
        const attr = node.attributes[i];
        if (attr && typeof attr.name === 'string' && attr.name.startsWith('data-ag-')) {
          return true;
        }
      }
    } else if (node.dataset && typeof node.dataset === 'object') {
      for (const k of Object.keys(node.dataset)) {
        if (/^(?:ag$|ag[A-Z0-9_-])/.test(k)) return true;
      }
    }
    return false;
  };

  const isExcludedMenuContext = (node) => {
    let cur = node && node.nodeType === 1 ? node : (node && node.parentElement ? node.parentElement : null);
    while (cur && cur.nodeType === 1) {
      if (hasExcludedPluginAttrOrId(cur)) return true;
      if (typeof cur.matches === 'function' && cur.matches(EXCLUDED_MENU_SEL)) return true;
      cur = cur.parentElement;
    }
    return false;
  };

  const isControlledByModelSelectorTrigger = (el) => {
    if (!el || el.nodeType !== 1) return false;
    const id = typeof el.getAttribute === 'function' ? String(el.getAttribute('id') || '').trim() : '';
    if (!id) return false;
    const triggers = document.querySelectorAll(`${MODEL_SELECTOR_TRIGGER_SEL}[aria-controls]`);
    for (const tr of triggers) {
      if (isExcludedMenuContext(tr)) continue;
      const ctrl = String(tr.getAttribute?.('aria-controls') || '').trim();
      if (!ctrl) continue;
      if (ctrl === id || ctrl.split(/\s+/).includes(id)) return true;
    }
    return false;
  };

  const isModelSelectorMenuContainer = (el) => {
    if (!el || el.nodeType !== 1) return false;
    if (isExcludedMenuContext(el)) return false;
    if (typeof el.matches === 'function' && el.matches(MODEL_SELECTOR_EXPLICIT_CONTAINER_SEL)) return true;
    if (typeof el.closest === 'function' && el.closest(MODEL_SELECTOR_EXPLICIT_CONTAINER_SEL)) return true;
    const testId = typeof el.getAttribute === 'function' ? String(el.getAttribute('data-testid') || '') : '';
    if (testId && testId.includes('model-selector')) return true;
    if (typeof el.querySelector === 'function' && el.querySelector(MODEL_SELECTOR_MUTATION_SEL)) return true;
    if (typeof el.querySelector === 'function' && el.querySelector('[data-cv-external-models-footer="true"], [data-model-label], [data-model-base]')) return true;
    if (isControlledByModelSelectorTrigger(el)) return true;
    return false;
  };

  const collectScopedMenus = (explicitRows) => {
    const menus = [];
    const seen = new Set();
    const addMenu = (m) => {
      if (!m || seen.has(m) || isExcludedMenuContext(m)) return;
      seen.add(m);
      menus.push(m);
    };
    for (const m of document.querySelectorAll(MODEL_SELECTOR_EXPLICIT_CONTAINER_SEL)) {
      addMenu(m);
    }
    for (const tr of document.querySelectorAll(`${MODEL_SELECTOR_TRIGGER_SEL}[aria-controls]`)) {
      if (isExcludedMenuContext(tr)) continue;
      const ids = String(tr.getAttribute?.('aria-controls') || '').trim().split(/\s+/).filter(Boolean);
      for (const id of ids) {
        const controlled = document.getElementById?.(id);
        if (controlled && typeof controlled.matches === 'function' && controlled.matches(GENERIC_MENU_CONTAINER_SEL)) {
          addMenu(controlled);
        }
      }
    }
    for (const r of explicitRows) {
      if (r.matches(MODEL_SELECTOR_TRIGGER_SEL)) continue;
      const parentMenu = r.closest?.(GENERIC_MENU_CONTAINER_SEL);
      if (parentMenu) addMenu(parentMenu);
    }
    return menus;
  };

  const isElementHidden = (el) => {
    if (!el || el.nodeType !== 1) return true;
    let cur = el;
    let hops = 0;
    while (cur && cur.nodeType === 1 && hops < 8) {
      if (cur.hidden === true) return true;
      if (typeof cur.getAttribute === 'function' && cur.getAttribute('aria-hidden') === 'true') return true;
      const st = cur.style;
      if (st && (st.display === 'none' || st.visibility === 'hidden')) return true;
      cur = cur.parentElement;
      hops += 1;
    }
    return false;
  };

  const resolveMatchKeyFromNameEl = (row, nameEl, fallbackAttrKey) => {
    if (fallbackAttrKey) return fallbackAttrKey;
    if (!nameEl) return '';
    const liveMain = readNameTextWithoutProviderPill(nameEl);
    if (
      liveMain &&
      nameEl.dataset?.cvRenderedMain &&
      liveMain === nameEl.dataset.cvRenderedMain &&
      row?.dataset?.cvMatchedLabel &&
      (nameEl.querySelector?.('[data-cv-provider-badge]') || row.querySelector?.('[data-cv-provider-badge]'))
    ) {
      return row.dataset.cvMatchedLabel;
    }
    return liveMain || String(nameEl.textContent || '').trim();
  };

  const buildVisibleTriggerSignature = (explicitRows, triggerSel) => {
    const parts = [];
    for (let i = 0; i < explicitRows.length; i += 1) {
      const r = explicitRows[i];
      if (!r || !r.matches(triggerSel)) continue;
      if (isElementHidden(r)) continue;
      const labelEl = r.querySelector('[data-testid="model-selector-trigger-label"]') || r;
      const key = resolveMatchKeyFromNameEl(r, labelEl, r.dataset?.modelLabel || '');
      parts.push(key);
    }
    return parts.join('\u001f');
  };

  let observer = null;

  function paint() {
    pending = false;
    pendingRafId = null;
    if (disposed) return;
    ensureStylesInjected();
    const triggerSel = MODEL_SELECTOR_TRIGGER_SEL;
    const explicitRowSel = `${triggerSel},${MODEL_SELECTOR_EXPLICIT_ROW_SEL}`;
    const explicitRows = Array.from(document.querySelectorAll(explicitRowSel)).filter((r) => !isExcludedMenuContext(r));
    const scopedMenus = collectScopedMenus(explicitRows);
    const rows = [];
    const seenRows = new Set();
    const pushRow = (r) => {
      if (!r || seenRows.has(r) || isExcludedMenuContext(r)) return;
      if (r.closest?.('[data-cv-external-models-footer="true"]')) return;
      seenRows.add(r);
      rows.push(r);
    };
    for (const r of explicitRows) pushRow(r);
    for (const scopedMenu of scopedMenus) {
      for (const r of scopedMenu.querySelectorAll(GENERIC_MENU_ITEM_SEL)) {
        pushRow(r);
      }
    }
    const currentTriggerSig = buildVisibleTriggerSignature(explicitRows, triggerSel);
    const hasNewMenu = scopedMenus.some((m) => !lastMenus.has(m));

    if (rows.length && (!allEntries.length || hasNewMenu || currentTriggerSig !== lastTriggerSig)) {
      refreshLabels();
    }
    lastMenus = new Set(scopedMenus);
    lastTriggerSig = currentTriggerSig;

    const menusWithMatchedCustomRows = new Set();

    if (allEntries.length) {
      for (const row of rows) {
        const isTrigger = row.matches(triggerSel);
        const isEffortGroup = row.matches('[data-testid="model-selector-effort-group-row"]');
        const isItem = row.matches('[data-testid="model-selector-item"], [data-testid="model-selector-picker-row"], [data-testid="model-selector-custom-item"]');

        let nameEl = null;
        let matchKey = '';

        if (isTrigger) {
          nameEl = row.querySelector('[data-testid="model-selector-trigger-label"]') || row;
          const attrKey = row.dataset?.modelLabel || '';
          const fallbackFirst = !attrKey && nameEl === row ? (nameEl.firstChild?.nodeType === 3 ? nameEl.firstChild.textContent?.trim() : '') : '';
          matchKey = resolveMatchKeyFromNameEl(row, nameEl, attrKey || fallbackFirst);
        } else if (isEffortGroup) {
          nameEl = row.querySelector('[data-testid="model-selector-effort-group"]') ||
            row.querySelector('[data-testid="model-selector-row-label-text"]') ||
            row.querySelector('[data-testid="model-selector-row-label"]') ||
            row.querySelector('span');
          matchKey = resolveMatchKeyFromNameEl(row, nameEl, row.dataset?.modelBase || row.dataset?.modelLabel || '');
        } else if (isItem) {
          nameEl = row.querySelector('[data-testid="model-selector-row-label-text"]') ||
            row.querySelector('[data-testid="model-selector-row-label"]') ||
            row.querySelector('span');
          matchKey = resolveMatchKeyFromNameEl(row, nameEl, row.dataset?.modelLabel || '');
        } else {
          const spans = Array.from(row.querySelectorAll('span'));
          nameEl = spans.find((el) => {
            if (el.hasAttribute?.('data-cv-provider-badge')) return false;
            return Boolean(findEntry(resolveMatchKeyFromNameEl(row, el, '')));
          });
          matchKey = resolveMatchKeyFromNameEl(row, nameEl, '');
        }

        const entry = findEntry(matchKey) || (nameEl ? findEntry(resolveMatchKeyFromNameEl(row, nameEl, '')) : null);
        const existingIcon = row.querySelector('[data-cv-brand]');

        if (!entry || !entry.brand) {
          if (existingIcon) existingIcon.remove();
          clearProviderBadge(row, nameEl);
          mountInlineEffortBar(row, null);
          continue;
        }

        if (!isTrigger) {
          const ownerPanel = row.closest?.('[data-testid="model-selector-panel"], [role="menu"], [role="listbox"]');
          if (ownerPanel) menusWithMatchedCustomRows.add(ownerPanel);
          const ownerContainer = row.closest?.(MODEL_SELECTOR_EXPLICIT_CONTAINER_SEL);
          if (ownerContainer) menusWithMatchedCustomRows.add(ownerContainer);
        }

        const nativeImg = row.querySelector('img[data-testid="model-selector-icon"]');
        const hasLoadedNativeImg = Boolean(nativeImg && nativeImg.complete && nativeImg.naturalWidth > 0);
        if (hasLoadedNativeImg) {
          if (existingIcon) existingIcon.remove();
        } else if (existingIcon?.dataset?.cvBrand !== entry.brand) {
          if (existingIcon) existingIcon.remove();
          const svg = createBrandSvg(entry.brand, 14);
          if (svg && nameEl) {
            const prevSlot = nameEl.previousElementSibling;
            if (isTrigger && nameEl === row) {
              const firstSpan = row.querySelector('span');
              if (firstSpan && firstSpan.parentElement === row) {
                firstSpan.before(svg);
              } else {
                row.prepend(svg);
              }
            } else if (prevSlot && prevSlot.matches('span[data-icon]:empty')) {
              svg.style.display = 'block';
              prevSlot.append(svg);
            } else if (!prevSlot || !prevSlot.matches('[data-icon]')) {
              nameEl.before(svg);
            }
          }
        }

        mountProviderBadge(row, nameEl, entry);
        mountInlineEffortBar(row, entry);
      }
    } else {
      for (const stale of document.querySelectorAll('[data-cv-picker-icon="true"], [data-cv-inline-effort-bar="true"], [data-cv-provider-badge]')) {
        if (stale.closest && stale.closest('.ctx-ext-center')) continue;
        stale.remove();
      }
    }

    const processedFooterHosts = new Set();
    const processedPanelRoots = new Set();
    const uniquePanelRoots = [];
    for (let i = 0; i < scopedMenus.length; i += 1) {
      const scopedMenu = scopedMenus[i];
      if (!scopedMenu) continue;
      const openPanelRoot = (typeof scopedMenu.closest === 'function' && scopedMenu.closest('[data-testid="model-selector-panel"], [role="menu"], [role="listbox"]')) || scopedMenu;
      if (openPanelRoot && !processedPanelRoots.has(openPanelRoot)) {
        processedPanelRoots.add(openPanelRoot);
        uniquePanelRoots.push({ scopedMenu, openPanelRoot });
      }
    }
    const allowGlobalRefreshFallback = uniquePanelRoots.length === 1;
    for (let i = 0; i < scopedMenus.length; i += 1) {
      const scopedMenu = scopedMenus[i];
      if (!scopedMenu) continue;
      const footerHost = resolveFooterHost(scopedMenu);
      if (footerHost && !processedFooterHosts.has(footerHost)) {
        processedFooterHosts.add(footerHost);
        mountMenuFooter(scopedMenu);
      }
    }
    for (let i = 0; i < uniquePanelRoots.length; i += 1) {
      const { scopedMenu, openPanelRoot } = uniquePanelRoots[i];
      if (
        allEntries.length > 0 &&
        !menusWithMatchedCustomRows.has(openPanelRoot) &&
        !menusWithMatchedCustomRows.has(scopedMenu)
      ) {
        scheduleMissingCustomModelsRefresh(openPanelRoot, allowGlobalRefreshFallback);
      }
    }
    if (observer && typeof observer.takeRecords === 'function') {
      try { observer.takeRecords(); } catch { }
    }
  }

  const FAST_SKIP_STREAM_TAGS = new Set(['PRE', 'CODE']);
  const FAST_SKIP_STREAM_TESTID_RE = /(?:^|[-_])(?:message-list|chat-messages|agent-response|assistant-message|user-message|message-content|markdown-body|code-block|streaming-text|thought-content)(?:$|[-_])/i;
  const FAST_SKIP_STREAM_CLASS_RE = /(?:^|\s)(?:message-list|chat-messages|agent-response|assistant-message|user-message|markdown-body|code-block|hljs|shiki|monaco-editor|view-lines|xterm)(?:\s|$)/i;
  const fastSkipNodeCache = new WeakMap();

  const isFastSkipStreamNode = (node) => {
    if (!node || node.nodeType !== 1) return false;
    const cached = fastSkipNodeCache.get(node);
    if (cached && cached.parent === node.parentElement) {
      return cached.skip;
    }
    const trail = [];
    let cur = node;
    let decided = null;
    while (cur && cur.nodeType === 1) {
      const curCached = fastSkipNodeCache.get(cur);
      if (curCached && curCached.parent === cur.parentElement) {
        decided = curCached.skip;
        break;
      }
      const tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
      if (tag === 'BODY' || tag === 'HTML') {
        decided = false;
        break;
      }
      const testId = typeof cur.getAttribute === 'function' ? String(cur.getAttribute('data-testid') || '') : '';
      if (testId && testId.includes('model-selector')) {
        decided = false;
        break;
      }
      const role = typeof cur.getAttribute === 'function' ? String(cur.getAttribute('role') || '') : '';
      if (role === 'menu' || role === 'listbox') {
        decided = false;
        break;
      }
      if (FAST_SKIP_STREAM_TAGS.has(tag)) {
        decided = true;
        break;
      }
      if (testId && FAST_SKIP_STREAM_TESTID_RE.test(testId)) {
        decided = true;
        break;
      }
      const cls = typeof cur.className === 'string' ? cur.className : '';
      if (cls && FAST_SKIP_STREAM_CLASS_RE.test(cls)) {
        decided = true;
        break;
      }
      trail.push(cur);
      cur = cur.parentElement;
    }
    const result = decided === true;
    for (let i = 0; i < trail.length; i += 1) {
      fastSkipNodeCache.set(trail[i], { parent: trail[i].parentElement, skip: result });
    }
    if (cur && cur.nodeType === 1 && cur !== node) {
      const curTag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
      if (curTag !== 'BODY' && curTag !== 'HTML') {
        fastSkipNodeCache.set(cur, { parent: cur.parentElement, skip: result });
      }
    }
    return result;
  };

  const isOwnInjectedNode = (node) => {
    if (!node || node.nodeType !== 1) return false;
    if (node.id === 'cv-model-picker-native-style') return true;
    if (typeof node.hasAttribute === 'function') {
      if (
        node.hasAttribute('data-cv-picker-icon') ||
        node.hasAttribute('data-cv-inline-effort-bar') ||
        node.hasAttribute('data-cv-provider-badge') ||
        node.hasAttribute('data-cv-external-models-footer')
      ) {
        return true;
      }
    }
    return false;
  };

  const nodeTouchesModelSelector = (node) => {
    if (!node || node.nodeType !== 1) return false;
    if (isOwnInjectedNode(node)) return false;
    if (isFastSkipStreamNode(node)) return false;
    if (isExcludedMenuContext(node)) return false;
    if (typeof node.matches === 'function' && node.matches(MODEL_SELECTOR_MUTATION_SEL)) return true;
    if (typeof node.matches === 'function' && node.matches(GENERIC_MENU_CONTAINER_SEL) && isModelSelectorMenuContainer(node)) return true;
    if (typeof node.querySelector === 'function') {
      const explicitHit = node.querySelector(MODEL_SELECTOR_MUTATION_SEL);
      if (explicitHit && !isExcludedMenuContext(explicitHit)) return true;
      const menuHit = node.querySelector(GENERIC_MENU_CONTAINER_SEL);
      if (menuHit && isModelSelectorMenuContainer(menuHit)) return true;
    }
    return false;
  };

  const isRelevantTargetEl = (targetEl) => {
    if (!targetEl || targetEl.nodeType !== 1) return false;
    if (isExcludedMenuContext(targetEl)) return false;
    if (typeof targetEl.closest === 'function') {
      if (targetEl.closest(MODEL_SELECTOR_MUTATION_SEL)) return true;
      const menuAnc = targetEl.closest(GENERIC_MENU_CONTAINER_SEL);
      if (menuAnc && isModelSelectorMenuContainer(menuAnc)) return true;
    }
    return false;
  };

  const isRelevantMutationList = (records) => {
    if (!Array.isArray(records) || records.length === 0) return true;
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      if (!rec) continue;
      const rawTarget = rec.target;
      const targetEl = rawTarget && rawTarget.nodeType === 1
        ? rawTarget
        : (rawTarget && rawTarget.parentElement ? rawTarget.parentElement : null);

      if (targetEl && isFastSkipStreamNode(targetEl)) continue;
      if (targetEl && isExcludedMenuContext(targetEl)) continue;

      if (rec.type === 'characterData') {
        if (isRelevantTargetEl(targetEl)) {
          return true;
        }
        continue;
      }

      if (rec.type === 'childList') {
        if (isRelevantTargetEl(targetEl)) {
          const added = rec.addedNodes;
          const removed = rec.removedNodes;
          let hasNonOwn = false;
          if (added && added.length) {
            for (let j = 0; j < added.length; j += 1) {
              if (!isOwnInjectedNode(added[j]) && !isExcludedMenuContext(added[j])) { hasNonOwn = true; break; }
            }
          }
          if (!hasNonOwn && removed && removed.length) {
            for (let j = 0; j < removed.length; j += 1) {
              if (!isOwnInjectedNode(removed[j]) && !isExcludedMenuContext(removed[j])) { hasNonOwn = true; break; }
            }
          }
          if (hasNonOwn) return true;
          continue;
        }
        if (rec.addedNodes && rec.addedNodes.length) {
          for (let j = 0; j < rec.addedNodes.length; j += 1) {
            if (nodeTouchesModelSelector(rec.addedNodes[j])) return true;
          }
        }
        if (rec.removedNodes && rec.removedNodes.length) {
          for (let j = 0; j < rec.removedNodes.length; j += 1) {
            if (nodeTouchesModelSelector(rec.removedNodes[j])) return true;
          }
        }
      }
    }
    return false;
  };

  const onModelsUpdated = (ev) => {
    if (disposed) return;
    const nextList = Array.isArray(ev?.detail) ? ev.detail : undefined;
    refreshLabels(nextList);
    paint();
  };
  window.addEventListener('cv:models-updated', onModelsUpdated);

  observer = new MutationObserver((records) => {
    if (disposed || pending) return;
    if (!isRelevantMutationList(records)) return;
    pending = true;
    pendingRafId = requestAnimationFrame(paint);
  });
  observer.observe(document, { subtree: true, childList: true, characterData: true });
  refreshLabels();
  paint();

  return {
    repaint: paint,
    refresh: (list) => { if (disposed) return; refreshLabels(list); paint(); },
    setOptions: (nextOpts) => {
      if (disposed || !nextOpts || typeof nextOpts !== 'object') return;
      const force = nextOpts.__force === true;
      let changed = false;
      for (const [k, v] of Object.entries(nextOpts)) {
        if (k === '__force' || v === undefined) continue;
        if (force || opts[k] === undefined) {
          opts[k] = v;
          changed = true;
        }
      }
      if (changed) paint();
    },
    dispose: () => {
      disposed = true;
      pending = false;
      if (pendingRafId != null) {
        try {
          if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(pendingRafId);
        } catch { }
        pendingRafId = null;
      }
      if (autoMenuRefreshTimers.size > 0) {
        for (const timer of autoMenuRefreshTimers) {
          clearTimeout(timer);
        }
        autoMenuRefreshTimers.clear();
      }
      try { observer.disconnect(); } catch { }
      try { window.removeEventListener('cv:models-updated', onModelsUpdated); } catch { }
    }
  };
}

module.exports = {
  MODEL_ICON_SYMBOLS,
  MODEL_ICON_SPRITE,
  stripThinkingEffortSuffix,
  resolveModelBrand,
  getBrandSvgMarkup,
  getBrandSvgDataUri,
  installModelIcons,
  clearModelIconCachesForTest
};
