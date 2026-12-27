'use strict';
// Réglages en jeu (PC et téléphone) : meilleurs réglages par jeu, en 3 profils, + touches et conseils.
// PC : « Appliquer » écrit le profil dans le fichier de config du jeu (rust/src/gamecfg.rs), jeu fermé, avec sauvegarde d'origine.
// Seuls les jeux dont le fichier a été lu sur un vrai PC ont `file` ; les autres = conseils à régler à la main.

const GC_PROFILES = [
  ['comp', 'Compétitif', 'Le plus de FPS et la meilleure visibilité'],
  ['bal', 'Équilibré', 'Belle image, FPS stables'],
  ['qual', 'Qualité visuelle', 'Le plus beau possible (bon PC)'],
];
const gcQ3 = (v) => ['Basse', 'Moyenne', 'Haute'][v] || v;
const gcQ5 = (v) => ['Basse', 'Moyenne', 'Élevée', 'Épique', 'Cinématique'][v] || v;
const gcOn = (v) => (v === 'True' || v === '1' ? 'Activé' : 'Désactivé');
const VS = 'Settings', FGS = '/Script/FortniteGame.FortGameUserSettings';

// ARK : 4 profils ; les lignes de l'ini moteur (6e colonne = son fichier) sans libellé sont comptées, pas listées. '' = ligne retirée.
const ARK_PROFILES = [
  ['potato', 'Potato (ini PvP)', 'Le plus de FPS possible : ni herbe, ni buissons, ni ombres'],
  ['low', 'Basse qualité', 'Beaucoup de FPS, image encore propre'],
  ['bal', 'Équilibré', 'Belle image, FPS stables'],
  ['qual', 'Qualité exceptionnelle', 'Le plus beau possible (très bon PC)'],
];
const ARK_S = '/Script/ShooterGame.ShooterGameUserSettings', SG = 'ScalabilityGroups';
const T = 'True', F = 'False';
const gcOff = (v) => (v === T ? 'Désactivé' : 'Activé');
const gcPct = (v) => `${Math.round(v * 100)} %`;
const gcSg = (label, key, vals) => [label, SG, `sg.${key}Quality`, vals, gcQ4];
const gcQ4 = (v) => ['Basse', 'Moyenne', 'Élevée', 'Épique'][v] || v;
// Réglages présents sous le même nom dans les deux ARK.
const ARK_COMMON = [
  gcSg('Distance d\'affichage', 'ViewDistance', ['0', '1', '2', '3']),
  gcSg('Ombres', 'Shadow', ['0', '0', '1', '3']),
  gcSg('Anticrénelage', 'AntiAliasing', ['0', '1', '2', '3']),
  gcSg('Post-traitement', 'PostProcess', ['0', '0', '1', '3']),
  gcSg('Textures', 'Texture', ['0', '1', '2', '3']),
  gcSg('Effets', 'Effects', ['0', '0', '2', '3']),
  ['Densité de l\'herbe', ARK_S, 'GroundClutterDensity', ['0.000000', '0.250000', '0.500000', '1.000000'], gcPct],
  ['Qualité du ciel', ARK_S, 'TrueSkyQuality', ['0.000000', '0.000000', '0.270000', '1.000000'], gcPct],
  ['Niveau de détail des objets', ARK_S, 'LODScalar', ['0.780000', '0.780000', '1.000000', '1.000000'], gcPct],
  ['Ombres lointaines', ARK_S, 'bDistanceFieldShadowing', [F, F, F, T], gcOn],
  ['Occlusion ambiante', ARK_S, 'bUseSSAO', [F, F, T, T], gcOn],
  ['Matériaux haute qualité', ARK_S, 'HighQualityMaterials', [F, F, T, T], gcOn],
  ['Surfaces haute qualité', ARK_S, 'HighQualitySurfaces', [F, F, T, T], gcOn],
  ['Effets visuels allégés', ARK_S, 'bLowQualityVFX', [T, T, F, F], gcOn],
  ['Modèles haute qualité', ARK_S, 'bHighQualityLODs', [F, F, F, T], gcOn],
  ['Chargement lointain du décor', ARK_S, 'bExtraLevelStreamingDistance', [F, F, F, T], gcOn],
  ['Décor lointain allégé', ARK_S, 'bUseLowQualityLevelStreaming', [T, T, F, F], gcOn],
  ['Filtrage anisotrope', ARK_S, 'bHighQualityAnisotropicFiltering', [F, F, T, T], gcOn],
  ['Bloom', ARK_S, 'bDisableBloom', [T, T, F, F], gcOff],
  ['Rayons de lumière', ARK_S, 'bDisableLightShafts', [T, T, F, F], gcOff],
  ['Grain de pellicule', ARK_S, 'bFilmGrain', [F, F, F, F], gcOn],
];
/** Lignes d'ini moteur : [libellé, section, clé, valeurs, texte, fichier]. */
const gcIni = (file, sec, pre, vals, txt) => txt.trim().split(/\s+/).map((l) => {
  const [k, v] = l.split('=');
  return [null, sec, pre + k, vals(v), String, file];
});
// Evolved : choisi dans les ini PvP de la communauté (BaseDeviceProfiles.ini). Laissés de côté exprès : ShowFlag.GameplayDebug et
// ShowFlag.Splines (cachent projectiles et faisceaux des largages), foliage.CullAll (cache les rochers, voit à travers des murs).
const ASE_DEV = 'Windows DeviceProfile';
const ASE_INI = gcIni('ase-ini', ASE_DEV, '+CVars=', (v) => [v, '', '', ''], `
  FX.MaxCPUParticlesPerEmitter=2 r.ViewDistanceScale=0 r.DetailMode=0 r.MaxAnisotropy=0 r.oneframethreadlag=1 r.TriangleOrderOptimization=1
  r.ShadowQuality=0 r.Shadow.CSM.MaxCascades=1 r.Shadow.CSM.TransitionScale=0 r.Shadow.DistanceScale=0.1 r.Shadow.MaxResolution=2
  r.Shadow.MinResolution=2 r.Shadow.RadiusThreshold=0.1 r.LightShaftQuality=0 r.LightShafts=0 r.LightFunctionQuality=0 r.EarlyZPass=0
  r.HZBOcclusion=0 r.Atmosphere=0 r.TrueSkyQuality=0 r.ReflectionEnvironment=0 r.RefractionQuality=0 r.SSR.Quality=0 r.SSS.SampleSet=0
  r.SSS.Scale=0 r.AmbientOcclusionLevels=0 r.AOTrimOldRecordsFraction=0 r.SSAOSmartBlur=0 r.BloomQuality=0 r.LensFlareQuality=0
  r.DepthOfFieldQuality=0 r.MotionBlurQuality=0 r.PostProcessAAQuality=0 r.SceneColorFringeQuality=0 r.SceneColorFringe.Max=0
  r.TonemapperQuality=0 r.UpsampleQuality=0 r.ExposureOffset=0.3 r.DefaultFeature.AmbientOcclusion=False r.DefaultFeature.AntiAliasing=0
  r.DefaultFeature.AutoExposure=False r.DefaultFeature.Bloom=False r.DefaultFeature.LensFlare=False r.DefaultFeature.MotionBlur=False
  ShowFlag.AmbientOcclusion=0 ShowFlag.AntiAliasing=0 ShowFlag.TemporalAA=0 ShowFlag.Atmosphere=0 ShowFlag.AtmosphericFog=0
  ShowFlag.Bloom=0 ShowFlag.CameraImperfections=0 ShowFlag.ColorGrading=0 ShowFlag.Decals=0 ShowFlag.DeferredLighting=0
  ShowFlag.DepthOfField=0 ShowFlag.Diffuse=0 ShowFlag.DirectLighting=0 ShowFlag.DirectionalLights=0 ShowFlag.DistanceFieldAO=0
  ShowFlag.EyeAdaptation=0 ShowFlag.LensFlares=0 ShowFlag.Lighting=0 ShowFlag.LightShafts=0 ShowFlag.MotionBlur=0 ShowFlag.PointLights=0
  ShowFlag.PostProcessing=0 ShowFlag.ReflectionEnvironment=0 ShowFlag.Refraction=0 ShowFlag.SkyLighting=0 ShowFlag.Specular=0
  ShowFlag.SpotLights=0 ShowFlag.Tonemapper=0 ShowFlag.Vignette=0`);
// Ascended (Engine.ini) : Lumen, nuages et brouillard volumétriques, ombres virtuelles coupés en Potato et Basse ; le reste en Potato.
const ASA_INI = [
  ...gcIni('asa-ini', 'SystemSettings', '', (v) => [v, v, '', ''], `
    r.DynamicGlobalIlluminationMethod=0 r.ReflectionMethod=0 r.Lumen.DiffuseIndirect.Allow=0 r.Lumen.Reflections.Allow=0
    r.VolumetricFog=0 r.Shadow.Virtual.Enable=0 r.ContactShadows=0 r.Water.SingleLayer.Reflection=0`),
  ...gcIni('asa-ini', 'SystemSettings', '', (v) => [v, '', '', ''], `
    r.Shadow.CSM.MaxCascades=0 r.MaterialQualityLevel=0 r.AmbientOcclusionLevels=0 r.SSR.Quality=0 r.BloomQuality=0 r.LensFlareQuality=0
    r.DepthOfFieldQuality=0 r.MotionBlurQuality=0 r.SceneColorFringeQuality=0 r.LightShaftQuality=0 r.FilmGrain=0 grass.sizeScale=0`),
];

// rows : [libellé, section, clé, [compétitif, équilibré, qualité] (null = pas touché), texte de la valeur].
// manual : [réglage, compétitif, qualité] à faire dans le jeu (pas dans un fichier sûr). keys : [action, touche, pourquoi].
const GAME_CFG = {
  valorant: {
    name: 'Valorant', file: true,
    note: 'Ferme Valorant avant d\'appliquer. Riot garde certains réglages sur ton compte : si un réglage revient, remets-le une fois dans le jeu.',
    rows: [
      ['Qualité des matériaux', VS, 'EAresIntSettingName::MaterialQuality', ['0', '1', '2'], gcQ3],
      ['Qualité des textures', VS, 'EAresIntSettingName::TextureQuality', ['0', '2', '2'], gcQ3],
      ['Qualité des détails', VS, 'EAresIntSettingName::DetailQuality', ['0', '1', '2'], gcQ3],
      ['Qualité de l\'interface', VS, 'EAresIntSettingName::UIQuality', ['0', '1', '2'], gcQ3],
      ['Vignette', VS, 'EAresBoolSettingName::VignetteEnabled', ['False', 'False', 'True'], gcOn],
      ['Améliorer la netteté', VS, 'EAresBoolSettingName::ImproveClarity', ['True', 'True', 'True'], gcOn],
      ['Netteté expérimentale', VS, 'EAresBoolSettingName::AdaptiveSharpenEnabled', ['True', 'True', 'False'], gcOn],
      ['Ombres', VS, 'EAresBoolSettingName::ShadowsEnabled', ['False', 'False', 'True'], gcOn],
      ['Distorsion', VS, 'EAresBoolSettingName::DisableDistortion', ['True', 'True', 'False'], (v) => (v === 'True' ? 'Désactivée' : 'Activée')],
      ['NVIDIA Reflex', VS, 'EAresIntSettingName::NvidiaReflexLowLatencySetting', ['2', '2', '1'], (v) => ['Désactivé', 'Activé', 'Activé + Boost'][v] || v],
    ],
    manual: [
      ['Bloom', 'Désactivé (moins de halo sur les capacités)', 'Activé'],
      ['Anticrénelage', 'MSAA 2x (ou Aucun si petit PC)', 'MSAA 4x'],
      ['Filtrage anisotrope', '4x', '16x'],
      ['Mode d\'affichage', 'Plein écran', 'Plein écran'],
      ['Limite de FPS', 'Désactivée, ou 2× la fréquence de ton écran', 'Fréquence de ton écran'],
      ['Couleur des ennemis', 'Jaune (deutéranopie) : ressort le mieux', 'Au choix'],
    ],
    keys: [
      ['Marcher', 'Maj gauche (maintenir)', 'Déplacement silencieux sans lâcher la visée'],
      ['S\'accroupir', 'Ctrl gauche', 'Accessible sans bouger la main'],
      ['Sauter', 'Espace + molette bas', 'Saut plus réactif pour les sauts sur caisses'],
      ['Capacités', 'C, Q, E, X (par défaut)', 'Garder les touches par défaut facilite le passage d\'un agent à l\'autre'],
      ['Ping', 'Clic molette', 'Signaler sans quitter les touches de déplacement'],
    ],
    tips: [
      'Le mode plein écran a moins de latence que « fenêtré sans bordure ».',
      'NVIDIA Reflex + Boost aide surtout quand ta carte graphique est à 100 %.',
      'Affiche les FPS (Vidéo › Stats) pour vérifier l\'effet d\'un profil.',
    ],
  },
  fortnite: {
    name: 'Fortnite', file: true,
    note: 'Ferme Fortnite avant d\'appliquer. Pour « Qualité visuelle », passe aussi le mode de rendu sur DirectX 12 dans le jeu.',
    rows: [
      ['Mode de rendu', 'D3DRHIPreference', 'PreferredFeatureLevel', ['es31', null, null], (v) => (v === 'es31' ? 'Performance' : v)],
      ['Distance d\'affichage', 'ScalabilityGroups', 'sg.ViewDistanceQuality', ['2', '3', '3'], gcQ5],
      ['Ombres', 'ScalabilityGroups', 'sg.ShadowQuality', ['0', '2', '3'], gcQ5],
      ['Anticrénelage', 'ScalabilityGroups', 'sg.AntiAliasingQuality', ['0', '2', '3'], gcQ5],
      ['Textures', 'ScalabilityGroups', 'sg.TextureQuality', ['1', '2', '3'], gcQ5],
      ['Effets', 'ScalabilityGroups', 'sg.EffectsQuality', ['0', '2', '3'], gcQ5],
      ['Post-traitement', 'ScalabilityGroups', 'sg.PostProcessQuality', ['0', '1', '3'], gcQ5],
      ['Feuillage', 'ScalabilityGroups', 'sg.FoliageQuality', ['0', '2', '3'], gcQ5],
      ['Herbe', FGS, 'bShowGrass', ['False', 'True', 'True'], gcOn],
      ['Flou de mouvement', FGS, 'bMotionBlur', ['False', 'False', null], gcOn],
      ['Synchro verticale', FGS, 'bUseVSync', ['False', 'False', 'False'], gcOn],
    ],
    manual: [
      ['Limite de FPS', 'Illimitée, ou fréquence de ton écran', 'Fréquence de ton écran'],
      ['NVIDIA Reflex', 'Activé + Boost', 'Activé'],
      ['Résolution 3D', '100 %', '100 %'],
      ['Mode de rendu', 'Performance', 'DirectX 12'],
    ],
    keys: [
      ['Édition', 'Touche proche de la main (F, G ou souris latérale)', 'Éditer vite sans lâcher ZQSD'],
      ['Éditer au relâchement', 'Activé (Jeu › Construction)', 'Valide l\'édition en lâchant la touche'],
      ['Constructions', 'Souris latérales + touches autour de ZQSD', 'Construire en bougeant'],
      ['Réinitialiser l\'édition', 'Clic droit', 'Recommencer une édition ratée vite'],
    ],
    tips: [
      'Le mode Performance double souvent les FPS sur un PC moyen.',
      'Garde la résolution 3D à 100 % : plus bas, l\'image devient floue.',
    ],
  },
  apex: {
    name: 'Apex Legends', file: true,
    note: 'Ferme Apex avant d\'appliquer.',
    rows: [
      ['Anticrénelage', '', 'setting.mat_antialias_mode', ['0', '12', '12'], (v) => (v === '12' ? 'TSAA' : 'Aucun')],
      ['Filtrage de texture', '', 'setting.mat_forceaniso', ['2', '4', '16'], (v) => `Anisotrope ${v}x`],
      ['Ombres du soleil', '', 'setting.csm_enabled', ['0', '1', '1'], gcOn],
      ['Ombres dynamiques', '', 'setting.shadow_enable', ['0', '0', '1'], gcOn],
      ['Éclairage volumétrique', '', 'setting.volumetric_lighting', ['0', '1', '1'], gcOn],
      ['Occlusion ambiante', '', 'setting.ssao_quality', ['0', '2', '3'], (v) => (v === '0' ? 'Désactivée' : `Niveau ${v}`)],
      ['Détail des effets', '', 'setting.particle_cpu_level', ['0', '1', '2'], gcQ3],
      ['Marques d\'impact', '', 'setting.r_createmodeldecals', ['0', '1', '1'], gcOn],
      ['Corps (ragdolls)', '', 'setting.cl_ragdoll_maxcount', ['0', '4', '8'], (v) => (v === '0' ? 'Désactivés' : v)],
      ['Synchro verticale', '', 'setting.mat_vsync_mode', ['0', '0', '0'], gcOn],
      ['Résolution adaptative', '', 'setting.dvs_enable', ['0', '0', '0'], gcOn],
    ],
    manual: [
      ['Champ de vision', '104 à 110', '90 à 104'],
      ['Budget de textures', 'Selon ta mémoire vidéo (moitié de la VRAM)', 'Le plus haut possible'],
      ['NVIDIA Reflex', 'Activé + Boost', 'Activé'],
      ['Mode d\'affichage', 'Plein écran', 'Plein écran'],
    ],
    keys: [
      ['S\'accroupir / glisser', 'Ctrl gauche (maintenir)', 'Glissade plus naturelle en courant'],
      ['Sauter', 'Espace + molette bas', 'Sauts plus réactifs'],
      ['Ping', 'Clic molette', 'Communiquer sans micro'],
      ['Soins rapides', '4 (cellule) / 5 (seringue) par défaut', 'Garde les soins sur des touches fixes'],
    ],
    tips: [
      'Steam › Apex › Propriétés › Options de lancement : « -novid » saute la vidéo d\'intro.',
      'Les profils ne touchent pas à ta sensi ni à ton champ de vision.',
    ],
  },
  ase: {
    name: 'ARK: Survival Evolved', file: true, profiles: ARK_PROFILES,
    note: 'Ferme ARK avant d\'appliquer. Potato modifie aussi l\'ini PvP du jeu (Engine\\Config\\BaseDeviceProfiles.ini) ; les autres profils retirent ces lignes. Une mise à jour ou une vérification des fichiers Steam peut l\'effacer : applique alors de nouveau.',
    rows: [
      ['Échelle de résolution', SG, 'sg.ResolutionQuality', ['75', '90', '100', '100'], (v) => `${v} %`],
      ...ARK_COMMON,
      gcSg('Ciel', 'TrueSky', ['0', '0', '1', '3']),
      gcSg('Végétation au sol', 'GroundClutter', ['0', '0', '1', '3']),
      gcSg('Ombres du terrain', 'HeightFieldShadow', ['0', '0', '1', '3']),
      ['Occlusion ambiante lointaine', ARK_S, 'bUseDistanceFieldAmbientOcclusion', [F, F, F, T], gcOn],
      ['Étalonnage des couleurs', ARK_S, 'bEnableColorGrading', [F, F, T, T], gcOn],
      ['Animations allégées', ARK_S, 'bLowQualityAnimations', [T, T, F, F], gcOn],
      ['Flou de mouvement', ARK_S, 'bMotionBlur', [F, F, F, F], gcOn],
      ['Synchro verticale', ARK_S, 'bUseVSync', [F, F, F, F], gcOn],
      ['Fougères et buissons', ASE_DEV, '+CVars=foliage.UseOcclusionType', ['0', '', '', ''], () => 'Supprimés', 'ase-ini'],
      ...ASE_INI,
    ],
    // Une ligne par profil, à coller dans Steam : -sm4, -d3d10, -nomansky et -lowmemory baissent la qualité.
    launch: ['-USEALLAVAILABLECORES -sm4 -d3d10 -nomansky -lowmemory -novsync', '-USEALLAVAILABLECORES -sm4 -d3d10 -nomansky -lowmemory -novsync',
      '-USEALLAVAILABLECORES -novsync', '-USEALLAVAILABLECORES -novsync'],
    manual: [
      ['Tremblement de caméra', '0', 'Au choix'],
      ['Mode d\'affichage', 'Plein écran', 'Plein écran'],
    ],
    keys: [],
    tips: [
      'Potato fait aussi disparaître certains rochers, perles, cristaux et nœuds de métal : pour récolter, passe en « Basse qualité ».',
      'Encore flou ? Remonte l\'échelle de résolution à 100 % dans le jeu : c\'est le réglage qui coûte le plus de FPS.',
      'Les serveurs non officiels ont leurs propres règles sur les ini : vérifie avant de jouer en PvP.',
    ],
  },
  asa: {
    name: 'ARK: Survival Ascended', file: true, profiles: ARK_PROFILES,
    note: 'Ferme ARK avant d\'appliquer. Potato et Basse qualité modifient aussi Engine.ini (Lumen, nuages, brouillard) ; les autres profils retirent ces lignes. Si le jeu les efface, applique de nouveau.',
    rows: [
      ...ARK_COMMON,
      gcSg('Illumination globale', 'GlobalIllumination', ['0', '1', '2', '3']),
      gcSg('Reflets', 'Reflection', ['0', '0', '1', '3']),
      gcSg('Feuillage', 'Foliage', ['0', '0', '2', '3']),
      gcSg('Matières', 'Shading', ['0', '0', '2', '3']),
      gcSg('Terrain', 'Landscape', ['0', '1', '2', '3']),
      ['Graphismes avancés', ARK_S, 'AdvancedGraphicsQuality', ['0', '1', '2', '3'], gcQ4],
      ['Toutes les ombres', ARK_S, 'bDisableShadows', [T, F, F, F], gcOff],
      ['Feuillage et eau qui réagissent', ARK_S, 'bEnableFluidInteraction', [F, F, F, T], gcOn],
      ['Traces de pas', ARK_S, 'bEnableFootstepDecals', [F, F, F, T], gcOn],
      ['Flou de mouvement', ARK_S, 'bUserMotionBlur', [F, F, F, F], gcOn],
      ['Synchro verticale', ARK_S, 'VSyncModeType', ['0', '0', '0', '0'], gcOn],
      ['Herbe', 'SystemSettings', 'grass.densityScale', ['0', '', '', ''], () => 'Supprimée', 'asa-ini'],
      ['Fougères et buissons', 'SystemSettings', 'foliage.DensityScale', ['0', '', '', ''], () => 'Le moins possible', 'asa-ini'],
      ['Nuages volumétriques', 'SystemSettings', 'r.VolumetricCloud', ['0', '0', '', ''], gcOn, 'asa-ini'],
      ['Finesse des modèles (Nanite)', 'SystemSettings', 'r.Nanite.MaxPixelsPerEdge', ['4', '2', '', ''], (v) => (v === '4' ? 'Très réduite' : 'Réduite'), 'asa-ini'],
      ...ASA_INI,
    ],
    manual: [
      ['Upscaling', 'DLSS (carte RTX) ou FSR, mode Performance', 'DLAA ou DLSS Qualité'],
      ['Génération d\'images', 'Désactivée en PvP (ajoute de la latence)', 'Au choix'],
      ['Tremblement de caméra', '0', 'Au choix'],
      ['Mode d\'affichage', 'Plein écran', 'Plein écran'],
    ],
    keys: [],
    tips: [
      'Aucune option de lancement Steam à mettre : celles d\'Evolved ne sont pas faites pour ce jeu.',
      'Le studio bloque au fil des mises à jour les commandes qui avantagent en PvP : l\'herbe ou les buissons peuvent rester malgré Potato.',
      'Ascended demande beaucoup plus que Evolved : sur un PC moyen, l\'upscaling compte autant que le profil.',
      'Grottes ou fonds marins gris ou trop sombres ? Passe en « Équilibré » : Lumen et le brouillard reviennent.',
    ],
  },
  cs2: {
    name: 'Counter-Strike 2',
    manual: [
      ['Ombres globales', 'Haute (voir les ombres ennemies)', 'Haute'],
      ['Boost contraste joueurs', 'Activé', 'Activé'],
      ['Détails des modèles / textures', 'Basse', 'Haute'],
      ['Ombrage / particules', 'Basse', 'Haute'],
      ['Anticrénelage', 'MSAA 4x', 'MSAA 8x'],
      ['FidelityFX Super Resolution', 'Désactivé', 'Désactivé'],
      ['NVIDIA Reflex', 'Activé + Boost', 'Activé'],
    ],
    keys: [
      ['Sauter', 'Espace + molette bas', 'Sauts plus réguliers'],
      ['Marcher', 'Maj gauche', 'Pas silencieux'],
      ['Lâcher la bombe / l\'arme', 'G', 'Par défaut, garde-le'],
    ],
    tips: ['Les ombres hautes coûtent peu et montrent les ennemis plus tôt.'],
  },
  ow2: {
    name: 'Overwatch 2',
    manual: [
      ['Qualité graphique', 'Basse', 'Ultra'],
      ['Échelle de rendu', '100 %', '100 %'],
      ['Limite de FPS', 'Personnalisée (fréquence écran + marge)', 'Fréquence de ton écran'],
      ['Champ de vision', '103 (maximum)', '103'],
      ['NVIDIA Reflex', 'Activé + Boost', 'Activé'],
      ['Qualité des textures', 'Moyenne', 'Ultra (si assez de VRAM)'],
    ],
    keys: [['Statistiques de performance', 'Ctrl + Maj + R', 'Affiche FPS et ping en jeu']],
    tips: ['Le champ de vision au maximum aide à voir les flancs.'],
  },
  rivals: {
    name: 'Marvel Rivals',
    manual: [
      ['Upscaling', 'DLSS / FSR Qualité', 'DLSS / FSR Qualité ou natif'],
      ['NVIDIA Reflex', 'Activé + Boost', 'Activé'],
      ['Ombres / effets', 'Basse', 'Haute'],
      ['Flou de mouvement', 'Désactivé', 'Désactivé'],
    ],
    keys: [],
    tips: ['Désactive le lissage de la souris s\'il est proposé dans Clavier et souris.'],
  },
  r6: {
    name: 'Rainbow Six Siege',
    manual: [
      ['Ombres', 'Moyenne (ombres ennemies visibles)', 'Haute'],
      ['Réflexions / éclairage', 'Basse', 'Haute'],
      ['Échelle de rendu', '100 %', '100 %'],
      ['Effets d\'objectif / profondeur de champ', 'Désactivés', 'Au choix'],
      ['Champ de vision', '84 à 90', '84 à 90'],
      ['NVIDIA Reflex', 'Activé + Boost', 'Activé'],
    ],
    keys: [['Se pencher', 'A / E (mode bascule)', 'Tirer en restant penché sans maintenir']],
    tips: [],
  },
  finals: {
    name: 'The Finals',
    manual: [
      ['Upscaling', 'DLSS Qualité', 'DLAA ou DLSS Qualité'],
      ['Illumination globale', 'Statique', 'Dynamique'],
      ['Ombres / effets', 'Basse', 'Haute'],
      ['NVIDIA Reflex', 'Activé + Boost', 'Activé'],
    ],
    keys: [],
    tips: [],
  },
  cod: {
    name: 'Call of Duty (BO6, Warzone)',
    manual: [
      ['Champ de vision', '100 à 120', '90 à 100'],
      ['Flou de mouvement', 'Désactivé', 'Désactivé'],
      ['Profondeur de champ', 'Désactivée', 'Au choix'],
      ['Grain de pellicule', '0', '0'],
      ['Ombres', 'Basse', 'Haute'],
      ['Upscaling', 'DLSS Qualité', 'Natif ou DLAA'],
      ['NVIDIA Reflex', 'Activé + Boost', 'Activé'],
    ],
    keys: [['Glissade / plongeon', 'Ctrl (appui court / maintenu)', 'Tout sur une seule touche']],
    tips: ['Textures selon ta mémoire vidéo : elles changent peu les FPS.'],
  },
  rl: {
    name: 'Rocket League',
    manual: [
      ['Qualité de rendu', 'Haute performance', 'Haute qualité'],
      ['Détail du rendu', 'Performance', 'Qualité'],
      ['Effets météo / flou', 'Désactivés', 'Au choix'],
      ['Caméra', 'Champ 110, distance 270, hauteur 100, angle -4, rigidité 0,45', 'Pareil'],
      ['Synchro verticale', 'Désactivée', 'Désactivée'],
    ],
    keys: [['Boost', 'Clic droit / R1', 'Selon ta manette']],
    tips: ['Les réglages caméra ci-dessus sont la moyenne des joueurs pros.'],
  },
  lol: {
    name: 'League of Legends',
    manual: [
      ['Mode fenêtre', 'Plein écran', 'Plein écran'],
      ['Limite de FPS', 'Illimitée ou 240', 'Fréquence de ton écran'],
      ['Qualité (personnages, effets)', 'Basse', 'Très haute'],
      ['Ombres', 'Désactivées', 'Activées'],
    ],
    keys: [
      ['Sorts', 'Lancement rapide', 'Un seul appui par sort'],
      ['Attaquer uniquement les champions', 'Maintenir une touche (par défaut `)', 'Évite de taper les sbires en combat'],
      ['Caméra', 'Libre + Espace pour recentrer', 'Voir plus de la carte'],
    ],
    tips: [],
  },
  minecraft: {
    name: 'Minecraft (Java)',
    manual: [
      ['Distance d\'affichage', '8 à 12 tronçons', '16 et plus'],
      ['Graphismes', 'Rapides', 'Détaillés'],
      ['Nuages / particules', 'Désactivés / Réduites', 'Détaillés / Toutes'],
      ['Synchro verticale', 'Désactivée', 'Au choix'],
    ],
    keys: [],
    tips: ['Le mod Sodium (Fabric) multiplie souvent les FPS par 2 ou 3.'],
  },
};

/** [[section, clé, valeur]] d'un profil (sans les réglages qu'il ne touche pas). */
const gcSet = (game, i) => game.rows.filter((r) => r[3][i] != null).map((r) => [r[1], r[2], r[3][i]]);
console.assert(gcSet(GAME_CFG.fortnite, 1).every((r) => r[1] !== 'PreferredFeatureLevel'), 'gcSet');

async function renderGameCfg(id) {
  const g = GAME_CFG[id];
  const canApply = window.PC && g.file;
  const profiles = g.profiles || GC_PROFILES;
  const out = [];
  // Un jeu peut avoir plusieurs fichiers (ARK) : leurs états sont réunis, il les faut tous pour appliquer.
  const files = g.rows ? [...new Set(g.rows.map((r) => r[5] || id))] : [];
  const ofFile = (f) => (r) => (r[5] || id) === f;
  let state = null, states = [];
  if (canApply) {
    try {
      states = await Promise.all(files.map((f) => call('gc.find', { id: f, keys: g.rows.filter(ofFile(f)).map((r) => [r[1], r[2]]) })));
      state = { path: states.every((s) => s.path) && states.map((s) => s.path).join('\n'), running: states[0].running,
        backup: (states.find((s) => s.backup) || {}).backup, values: Object.assign({}, ...states.map((s) => s.values)) };
    } catch (e) { state = { error: e.message }; }
  }
  const status = h('p.small', { style: { color: 'var(--accent)', minHeight: '18px' } });
  const btns = [];
  const run = async (fn) => {
    btns.forEach((b) => { b.disabled = true; });
    try { await fn(); } catch (e) { status.textContent = e.message; btns.forEach((b) => { b.disabled = false; }); return; }
    setTimeout(() => refresh(), 1500); // relit les valeurs du fichier
  };

  if (canApply) {
    const found = state && state.path;
    out.push(h('div.pc-card',
      h('div.cap', 'Fichier de réglages'),
      h('p.small.muted', { style: { whiteSpace: 'pre-line' } }, found ? state.path : (state && state.error) || 'Introuvable : lance le jeu une fois sur ce PC, puis reviens ici.'),
      state && state.running ? h('p.small', { style: { color: 'var(--accent)' } }, `${tr('Le jeu est lancé : ferme-le pour appliquer un profil.')}`) : null,
      h('p.small.muted', g.note),
      state && state.backup ? h('div.row',
        h('span.small.muted.grow', `${tr('Copie d\'origine gardée le')} ${new Date(state.backup).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' })}`),
        btns[btns.push(h('button.btn.ghost.small', { onclick: () => run(async () => {
          for (const [i, f] of files.entries()) if (states[i].backup) await call('gc.restore', { id: f });
          status.textContent = tr('Réglages d\'origine remis.');
        }) }, '↺ Remettre mes réglages d\'origine')) - 1]) : null,
      h('div.row',
        h('span.small.muted.grow', id === 'apex' ? 'Supprime le fichier vidéo : Apex le recrée au prochain lancement (résolution et champ de vision compris).'
          : 'Efface les réglages graphiques des profils : le jeu remet ses valeurs par défaut au prochain lancement. Touches et sensi gardées.'),
        btns[btns.push(h('button.btn.ghost.small', { disabled: !found || state.running, onclick: () => run(async () => {
          for (const f of files) await call('gc.apply', { id: f, set: g.rows.filter(ofFile(f)).map((r) => [r[1], r[2], '']) });
          status.textContent = tr('Réglages de base du jeu remis. Lance le jeu pour voir.');
        }) }, '↺ Réglages de base du jeu')) - 1]),
      status));
  }
  if (window.PC && id === 'rl') { // rang lu dans le log du jeu à la dernière recherche classée
    const r = await call('gc.rlRank').catch(() => null);
    out.unshift(h('div.pc-card', h('div.cap', 'Ton rang'), r
      ? h('div.row', h('img', { src: r.icon, width: 56, height: 56, alt: '' }), h('div.grow', h('b', r.name), h('div.small.muted', `${r.mode} · ${tr('dernière recherche classée')}`)))
      : h('p.small.muted', 'Lance une partie classée dans Rocket League, puis reviens ici.')));
  }

  if (g.rows) {
    out.push(h('div.gc-profiles', profiles.map(([pid, name, desc], i) => {
      const cur = state && state.values;
      const active = cur && g.rows.every((r) => r[3][i] == null || (cur[r[2]] || '') === r[3][i]);
      const hidden = g.rows.filter((r) => !r[0] && r[3][i]).length;
      const btn = canApply ? h('button.btn.small', { disabled: !(state && state.path) || state.running || active,
        onclick: () => run(async () => {
          let n = 0;
          for (const f of files) n += await call('gc.apply', { id: f, set: gcSet({ rows: g.rows.filter(ofFile(f)) }, i) });
          status.textContent = `${tr('Profil')} ${tr(name)} ${tr('appliqué')} (${n} ${tr('réglages')}). ${tr('Lance le jeu pour voir.')}`;
        }) }, active ? 'Actif' : 'Appliquer') : null;
      if (btn) btns.push(btn);
      return h('div.pc-card.gc-prof',
        h('div.row', h('div.grow', h('div.cap', name), h('div.small.muted', desc)), btn),
        h('ul.small.gc-list', g.rows.filter((r) => r[0] && r[3][i]).map((r) => h('li',
          h('span.muted', r[0]), h('b', tr(r[4](r[3][i]))))),
          hidden ? h('li', h('span.muted', 'Autres lignes ini (ombres, lumières, effets)'), h('b', String(hidden))) : null));
    })));
  }

  if (g.launch) {
    out.push(h('div.pc-card',
      h('div.cap', 'Options de lancement Steam'),
      h('p.small.muted', 'L\'app ne peut pas les mettre elle-même. Dans Steam : clic droit sur le jeu › Propriétés › Options de lancement. Remplace toute la ligne quand tu changes de profil : celles de Potato et Basse qualité enlèvent ombres, lumières et ciel.'),
      h('table.gc-table', profiles.map(([, name], i) => h('tr', h('td.muted', name), h('td', g.launch[i]),
        h('td', h('button.btn.ghost.small', { onclick: async (e) => {
          const b = e.currentTarget;
          const ok = await navigator.clipboard.writeText(g.launch[i]).then(() => true, () => false);
          b.textContent = tr(ok ? 'Copié' : 'Copie impossible');
        } }, 'Copier')))))));
  }
  if (g.manual && g.manual.length) {
    out.push(h('div.pc-card',
      h('div.cap', g.rows ? 'À régler dans le jeu' : 'Réglages conseillés (à faire dans le jeu)'),
      h('table.gc-table',
        h('tr', h('th', 'Réglage'), h('th', profiles[0][1]), h('th', profiles[profiles.length - 1][1])),
        g.manual.map(([a, b, c]) => h('tr', h('td.muted', a), h('td', b), h('td', c))))));
  }
  if (g.keys && g.keys.length) {
    out.push(h('div.pc-card',
      h('div.cap', 'Touches conseillées'),
      h('table.gc-table', g.keys.map(([a, k, why]) => h('tr', h('td', a), h('td', h('b', k)), h('td.muted', why))))));
  }
  if (g.tips && g.tips.length) out.push(h('div.pc-card', h('div.cap', 'Bon à savoir'), h('ul.small.muted', g.tips.map((t) => h('li', t)))));
  if (!g.file) out.push(h('p.small.muted', 'Pour ce jeu, l\'app ne peut pas encore appliquer les réglages elle-même : règle-les dans le jeu.'));
  return h('div.gc', out);
}

/** Page « Réglages en jeu » : choix du jeu puis ses réglages. */
async function renderGameCfgPage() {
  let cur = localStorage.getItem('gcfg');
  if (!GAME_CFG[cur]) cur = 'valorant';
  const ids = Object.keys(GAME_CFG).sort((a, b) => GAME_CFG[a].name.localeCompare(GAME_CFG[b].name));
  const pick = h('select', { onchange: (e) => { localStorage.setItem('gcfg', e.target.value); refresh(); } },
    ids.map((id) => h('option', { value: id, selected: id === cur }, GAME_CFG[id].name + (GAME_CFG[id].file && window.PC ? ' ✓' : ''))));
  return [
    h('p.muted', 'Les meilleurs réglages par jeu : un profil compétitif, un équilibré et un pour la qualité visuelle.'),
    h('label.sens-f', h('span.small.muted', 'Jeu'), pick),
    window.PC ? h('p.small.muted', '✓ = l\'app applique le profil toute seule (jeu fermé, avec copie de tes réglages d\'origine).') : null,
    await renderGameCfg(cur),
  ];
}

// Téléphone : pas de page à part, déjà l'onglet « Réglages » de Valorant et Fortnite.
if (window.PC) GAMES.push({ id: 'gcfg', always: true, name: 'Réglages en jeu', label: 'Réglages jeux', glyph: '🛠️', fluent: 0xEC7A,
  tabs: [{ id: 'main', label: 'Réglages', render: renderGameCfgPage }] });
