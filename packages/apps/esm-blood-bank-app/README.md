# SIH Salus Banco de Sangre

Microfrontend base para construir los flujos de Banco de Sangre. Incluye Inicio, Donantes, Selección del postulante, Extracción, Laboratorio, Transferencias, Inventario y Transfusiones.

El [contrato de texto y confirmaciones de guardado](TEXT_AND_SAVE_CONTRACT.md) documenta el límite heredado del lote de bolsa, los mensajes por operación, los límites del frontend y los requisitos de persistencia en OpenMRS.

## Límites actuales

- Inicio compone accesos operativos según cuatro permisos de vista y los permisos de destino. Sus tarjetas consultan los adaptadores de cada sección, y las alertas abren Inventario filtrado por una unidad exacta. Ver [Inicio y permisos de backend](src/sections/dashboard/README.md).
- Donantes y Registro de donantes incluyen búsqueda, filtros y paginación. Ver detalle abre una pantalla completa en `/blood-bank/donors/:donorId`, con opción de volver al listado, datos personales de la última donación registrada e Historial de donaciones ordenado por fecha. No permite editar ni muestra respuestas de entrevista/motivos de exclusión.
- El botón Registrar donación, a la derecha del historial, abre Selección con una nueva postulación y datos personales editables. Requiere permisos de Donantes y Selección. Solo copia identidad/datos personales; modalidad, examen, entrevista y calificación requieren una evaluación nueva. Los viajes previos no se copian.
- Selección del postulante incluye listado, filtros, formulario por etapas e impresión. El OMOD guarda cada etapa.
  Teléfono y celular son opcionales. Si se ingresan, deben tener exactamente 7 y 9 dígitos respectivamente antes de completar Datos personales o Examen físico.
  Los viajes son opcionales y se registran como una lista de lugar, permanencia y fecha.
  Las observaciones del examen físico y precalificación admiten hasta 500 unidades UTF-16.
- Extracción incluye cola de seleccionados, etiquetas de unidad/tubo, volumen, registro y constancia imprimible.
- Laboratorio / Tamizaje incluye recepción, siete pruebas, trazabilidad de reactivos, revisión e impresión.
- Transferencias y Seguimientos conservan sus rutas y permisos. La gestión de casos y solicitudes requiere que el OMOD implemente sus endpoints.
- Transfusiones y Laboratorio / Compatibilidad incluyen la emisión del FR08 desde Órdenes y su atención con el inventario de OpenMRS. Programada y Urgente usan el circuito regular. Muy urgente verifica la autorización y pasa por entrega completa antes de las pruebas pendientes, con registro del resultado y de su comunicación. Ver [Atención transfusional](src/sections/transfusions/README.md).
- El módulo utiliza la sesión de OpenMRS y persiste sus operaciones mediante el OMOD. Los flujos experimentales siguen sujetos a la habilitación y los permisos del servidor.
- La repetición de Tamizaje guarda una ronda vinculada al informe original.
- El circuito transfusional usa el OMOD para preparación, muestra del receptor, asignación, compatibilidad, despacho, consulta de devoluciones, Hoja de conducción y FR02. Cada pantalla requiere los privilegios de su sección y la configuración del módulo.
- Las pantallas se prueban dentro de la SPA de OpenMRS, con su sesión, navegación compartida y controles de privilegios. Los datos y adaptadores sintéticos de Vitest están en `test/doubles/`.

El máximo de 500 unidades UTF-16 también se aplica a las observaciones de detección de seguimientos al guardar un borrador o completar el flujo.

## Contratos de integración

### Consentimientos FR05 y FR12

- En **Selección → Ver postulación → Revisión**, el evaluador imprime y registra
  el FR05 de una postulación seleccionada vinculada a un paciente y una visita
  de OpenMRS. **Extracción** requiere una decisión otorgada antes de etiquetar
  y de guardar el volumen. Las extracciones históricas siguen consultables.
- Al emitir el FR08 en **Órdenes**, el sistema abre el FR12. Para consultar
  un registro existente se usa **Consentimiento informado** en la tarjeta de
  transfusión. El FR12 permite registrar el consentimiento otorgado. En el
  flujo regular, Banco de Sangre puede registrar la recepción y requiere un
  FR12 otorgado para continuar la atención.
- En PC13, la autorización del FR08 habilita el despacho muy urgente antes de
  las pruebas de compatibilidad. Enfermería verifica el FR12 vigente y sigue
  reconociendo las excepciones por emergencia ya registradas.
- El historial conserva las negativas y revocaciones registradas anteriormente
  y las entregas originales. Banco de Sangre consulta en el historial las
  devoluciones y las inspecciones que el OMOD vincula al despacho. El regreso
  físico de unidades se gestiona según el procedimiento del hospital.
- La impresión del FR12 sigue la distribución del formato de PRONAHEBAS.
  La impresión se habilita al guardar y muestra la decisión, la fecha y el
  nombre del representante si corresponde. El registro digital se vincula al FR08.
- Importar los CSV de [openmrs-config](openmrs-config) con Initializer en la
  distribución de OpenMRS. Los UUID por defecto están en `paperConsent` y se
  pueden configurar por entorno. Los autores necesitan un proveedor asociado,
  `Get Encounters`, `Add Encounters`, los permisos de observaciones que exige
  REST y el privilegio de su sección. Banco de Sangre y Enfermería requieren
  lectura de encuentros y observaciones además de sus accesos existentes.
- Cada decisión agrega un encuentro en la visita y una observación versionada
  con el identificador de postulación o de orden, la decisión, la fecha y el
  firmante. El FR12 nuevo se registra sin folio y se conserva la lectura de los
  registros anteriores. El FR05 requiere la referencia del original en papel.
  El hospital debe aprobar los formularios y su circuito antes de utilizarlos
  para atención clínica.
- El FR05 necesita el `patientUuid` y el `visitUuid` devueltos por la API de postulaciones.

- Ruta OpenMRS: `/blood-bank`.
- Tras el login estándar, `/home` selecciona el dashboard de Banco de Sangre si es el único autorizado para el usuario. La extensión `homepage-dashboard-slot` redirige `/home/blood-bank` a `/blood-bank` sin requerir `app:home` ni cambiar el ESM de login. El módulo debe estar incluido en el SPA y el rol necesita `app:home.bancoSangre`.
- Privilegio de entrada: `app:home.bancoSangre`, declarado en `src/routes.json` y centralizado para TypeScript en `src/access/blood-bank-privileges.ts`.
- Las secciones tienen privilegios propios en `src/access/blood-bank-privileges.ts`. `src/navigation/blood-bank-navigation.ts` los asocia a los enlaces y `src/blood-bank-app.component.tsx` protege el acceso por URL directa. Seguimiento de donante y de receptor tienen privilegios independientes; la antigua ruta `/laboratory/follow-up` redirige al seguimiento del donante.
- El rol y sus privilegios se crean y asignan en OpenMRS; las constantes TypeScript no los crean en el backend. Se requieren el privilegio de entrada y el de la sección. La API real también debe verificar autorización.
- Las pantallas están bajo `src/sections/`; `src/shared/` contiene componentes reutilizables y `src/api/` contiene los adaptadores de OpenMRS.
- En OpenMRS, `src/root.component.tsx` registra `blood-bank-nav-slot` mediante `useLeftNav`. `src/navigation/blood-bank-nav.extension.tsx` aporta al slot los enlaces visibles según privilegios. La barra lateral compartida la dibuja `esm-primary-navigation-app`; el ESM no la duplica. El enlace global a Inicio sigue siendo responsabilidad de `esm-home-app`.
- Donantes permanece activo en `/blood-bank/donors` y sus rutas de detalle. Se reconoce el límite de segmento `/donors/`, no prefijos similares como `/donors-other`. Inicio y Selección no quedan activos en el detalle; la visibilidad y los permisos no cambian. La base de la SPA se obtiene de OpenMRS.
- Dependencia declarada: `webservices.rest >= 2.24.0`.
- Endpoints del OMOD:
  - `GET /ws/rest/v1/bloodbank/dashboard`
  - `GET /ws/rest/v1/bloodbank/donors`
  - `GET /ws/rest/v1/bloodbank/inventory`
  - `GET|POST /ws/rest/v1/bloodbank/inventory/intakes`
  - `GET|POST /ws/rest/v1/bloodbank/applications`
  - `POST /ws/rest/v1/bloodbank/applications/admission`
  - `PUT /ws/rest/v1/bloodbank/applications/:uuid/draft`
  - `PUT /ws/rest/v1/bloodbank/applications/:uuid/steps` para `admission`, `personal`, `physical`, `interview` y `qualification`
  - `PUT /ws/rest/v1/bloodbank/applications/:uuid/selection`
  - `GET /ws/rest/v1/bloodbank/applicants/history`
  - `GET|POST /ws/rest/v1/bloodbank/collections` y `PUT /ws/rest/v1/bloodbank/collections/:uuid`
  - `GET|PUT /ws/rest/v1/bloodbank/screenings/:uuid` y rutas de muestra de aféresis bajo `/ws/rest/v1/bloodbank/screenings/apheresis`
  - `PUT /ws/rest/v1/bloodbank/screenings/:uuid/repeats`
  - `GET /ws/rest/v1/bloodbank/fractionation`, `POST /start`, `PUT /:uuid` y `POST /:uuid/finalize`

Para probar localmente instala una compilación compatible de `openmrs-module-bloodbank` y configura los conceptos, tipos de encuentro y privilegios del entorno.

Usa la [guía de desarrollo del frontend](../../../README.md#quick-start) para
conectar el servidor de desarrollo al OpenMRS de prueba y abre
`/openmrs/spa/blood-bank` en el origen del SPA. La API usa la sesión y los
privilegios de OpenMRS.

El backend continúa siendo la autoridad para autorización y persistencia. Usa datos sintéticos en el entorno de pruebas.

### Presentación de las pantallas de Banco de Sangre

Inicio usa una vista amplia de tareas para un único perfil y un mosaico compacto
para Responsable o dos o más permisos de Inicio distintos. Conserva cabecera,
menú, orden de áreas y accesos autorizados, sin comparar nombres de roles ni
duplicar contenido. El bloque de vencimientos queda al final, separado de las
métricas de Inventario; ambos comparten una consulta autorizada.

El Inicio de un único perfil de Selección y extracción incluye resúmenes y una
vista previa de pendientes con accesos al formulario de entrevista y a la
extracción concreta. Cada acceso revalida el ID y estado actual, conserva los
guards de su destino y no guarda ni avanza el proceso al abrirlo.

El perfil único de Laboratorio también incluye resúmenes compactos y pendientes
filtrables por Tamizaje, Compatibilidad o Fraccionamiento. Las acciones abren la
muestra o ronda exacta; Fraccionar localiza y selecciona la unidad, sin iniciar
un lote hasta pulsar la acción habitual. Indicadores y filas comparten una
lectura por fuente autorizada. Los perfiles combinados conservan el mosaico.

Donantes, Selección, Extracción y Tamizaje comparten fondo blanco, `PageHeader` de `esm-styleguide`, tarjetas con título/unidad pequeña/valor y tablas Carbon. Los colores de campos y encabezados de tabla se mantienen para distinguir controles. Los cambios están limitados al ESM, sin alterar componentes globales ni privilegios existentes; el detalle añade una ruta interna protegida por el permiso de Donantes.

`src/shared/blood-bank-page-illustration.component.tsx` centraliza las ilustraciones de cabecera: `PatientsPictogram` (Donantes), `UserFollowIcon` ampliado (Selección, mismo símbolo que el navbar), `BloodBankPictogram` (Extracción) y `LaboratoryPictogram` (Tamizaje, igual que Laboratorio).

Transfusiones utiliza `RainDrop` y Compatibilidad `IbmDevopsTest` de Carbon; este
último coincide con el símbolo de su barra lateral. Se amplían con los mismos
tokens del ESM y mantienen ubicación/hora y permisos de sus secciones. Los
formularios transfusionales compactan el espacio entre progreso y contenido;
sus confirmaciones de asignación, resultados y entrega usan un triángulo de
advertencia, efectos resumidos y acciones pequeñas. Las muestras se representan
con tubos de ensayo rojos en SVG, sin cambiar estados ni reglas clínicas.

El detalle no repite el nombre del donante debajo de la cabecera: lo conserva en Datos personales. Volver al listado utiliza la composición `PageHeader`/`PageHeaderContent`. El marco de datos reduce espacios con tokens de Carbon y el título Historial de donaciones utiliza `heading-03`, sin tamaños tipográficos personalizados ni cambios a otros formularios.

Historial de donaciones incluye fechas Desde/Hasta (límites inclusivos), modalidad y búsqueda por código de unidad o número de postulación. Los filtros se combinan, reinician la paginación y pueden limpiarse; no editan registros ni cambian el orden de más reciente a más antiguo. Un rango invertido muestra una advertencia, no un falso historial vacío. El filtrado es local sobre los registros del contrato de lectura; antes de introducir paginación de servidor habrá que acordar filtros y orden con la API.

El historial de reacciones adversas comparte los reportes del flujo de
Extracción y conserva los ejemplos históricos de prueba. **Registrar reacción
adversa** está disponible durante la colecta y desde el registro de una
donación terminada. El mismo reporte se consulta y se imprime desde
**Selección → Revisión**, **Registro de Donantes (FR06)** e **Historial del
donante**. La marca de complicación se deriva del reporte.

Para evaluar, el profesional médico requiere
`app:home.bancoSangre.donantes.reacciones.evaluar` además del acceso a
Extracción. El CSV de `openmrs-config/privileges` declara el privilegio. Una
extracción activa con una reacción pendiente espera la evaluación. La
interrupción sin unidad conserva el intento y su reporte, sin generar stock
ni emitir constancia. La aptitud del donante y la disposición de la unidad
siguen sus flujos propios.

El reporte se guarda vinculado a la extracción mediante `/ws/rest/v1/bloodbank/collections/{id}/donor-reactions`. El imprimible sigue el formato institucional de Santa Clotilde y conserva la evaluación médica como sección adicional.
La identificación, las mediciones del examen físico y los datos confirmados
de Extracción se muestran en solo lectura. La presión al inicio de la donación
y a los veinte minutos se registra por separado de los signos vitales de la
reacción. El lugar, las condiciones, los síntomas y la profesión se registran
cuando se conocen. El nombre de quien notifica y el de quien evalúa se toman
de la sesión y se guardan junto con la fecha y hora de cada registro.

Todas las cabeceras del ESM muestran a la derecha la ubicación activa de `useSession` y la fecha/hora local con `formatDatetime`. `src/shared/blood-bank-page-header.component.tsx` reutiliza `PageHeaderContent` para las pantallas operativas y comparte el contexto con las cabeceras de Inicio, Inventario y las bases de pantalla. El reloj se actualiza mientras la pantalla está abierta; no se fija un hospital en el código.

Los guardados correctos de Selección, Extracción y Tamizaje llaman a `showSnackbar` a través de `src/shared/notify-success.ts`: notificaciones cerrables, con autocierre a los cinco segundos, en el host global existente (abajo a la izquierda). No se crea un host ni un componente de notificaciones propio, ni se modifica su posición global. Los errores de guardado y las advertencias clínicas permanecen dentro del formulario. Los mensajes no incluyen datos personales ni detalles técnicos del backend.

`BloodBankApi.getDonorDetail` y `getDonorRegistry` son contratos de lectura separados del flujo de extracción. `src/api/donors.api.ts` mapea los endpoints `GET /ws/rest/v1/bloodbank/donors/:id` y `GET /ws/rest/v1/bloodbank/donations`; Deben autorizarse en el servidor con el acceso correspondiente a Donantes. No exigen ni conceden permisos adicionales de Extracción desde el frontend.

El contrato `DonorDetail` incluye el tipo de documento y una referencia opcional `patientUuid`; no se inventan UUIDs de OpenMRS. La navegación a Selección transporta solo el ID del donante en el estado del router y vuelve a consultar el detalle bajo autorización. La referencia se consume una vez para no reabrir el formulario. Si falla la lectura, se permite reintentar o cancelar sin crear una postulación vacía.

## Selección del postulante

Ruta integrada: `/openmrs/spa/blood-bank/applicant-selection`.
El usuario necesita `app:home.bancoSangre` y `app:home.bancoSangre.seleccionPostulante`.
No cambia el login, el navbar compartido, ni añade un standalone.

Incluye Admisión → Datos personales → Examen físico → Entrevista → Precalificación → Revisión.
La entrevista registra medicamentos, vacunas y enfermedades en listas. Revisión e impresión leen tanto las listas como los detalles de formularios anteriores.
Al finalizar el examen físico regresa al listado: **Entrevistar** permite revisar las tres primeras etapas sin editarlas.
La X abre una confirmación con dos acciones: **Seguir editando** y **Salir**. La casilla **Guardar el avance antes de salir** está marcada por defecto en Selección, Extracción y Tamizaje. Desmarcarla descarta solo los cambios no guardados, sin eliminar el registro previo. Durante el guardado no se permite otra salida ni un segundo envío; un fallo mantiene el formulario y su edición. Los documentos finalizados conservan su cierre de consulta sin guardar. La advertencia del examen físico mantiene sus tres decisiones clínicas independientes.
La revisión incluye el formulario imprimible para firmas físicas.

El OMOD conserva el formulario y su revisión. Completar Datos personales crea la visita de la postulación y Examen físico guarda observaciones tipadas. Cerrar Revisión confirma la entrevista y precalificación, registra sus observaciones y actualiza `banco_postulante`. El borrador conserva el progreso intermedio.

Un código y documento que no corresponden bloquean la admisión. El aviso de antecedentes no revela el motivo.
Al guardar la revisión, solo **Apto** pasa a **Seleccionado**; los otros resultados quedan como **No apto temporal/permanente**.
Selección por sí sola no crea un donante ni una unidad, ni habilita transfusiones.
Los seleccionados pasan a Extracción. Completar Etiqueta crea una muestra en Tamizaje; registrar el volumen muestra la unidad en Inventario en cuarentena.
Guardar Registro actualiza Donantes; guardar Constancia retira la postulación del listado activo y conserva sus antecedentes.

El detalle de archivos, mapeo del modelo y límites clínicos está en [Selección del postulante](src/sections/applicant-selection/README.md).

## Extracción y Tamizaje

- Extracción (`/openmrs/spa/blood-bank/collection`): requiere `app:home.bancoSangre.extraccionAferesis`.
- Laboratorio / Tamizaje (`/openmrs/spa/blood-bank/laboratory/screening`): requiere `app:home.bancoSangre.laboratorio.tamizaje`.

También requieren el privilegio de entrada del módulo; mantienen los enlaces y guards existentes, sin cambiar navbar ni login.
Tamizaje separa Donantes y Seguimientos, con colas e historiales independientes. En Donantes se busca y confirma una postulación para registrar una muestra de aféresis.
La muestra de aféresis no crea una unidad ni cambia la decisión de selección.
Ver [Tamizaje por origen](src/sections/laboratory/screening/README.md) para contratos,
compatibilidad, permisos, escenarios de prueba y requisitos del OMOD.
Los contratos de API están en `src/api/blood-bank-processing.api.ts`.
Los desplegables de Etiqueta consultan los conceptos de OpenMRS. Configurar los UUID en `collectionLabelConcepts` según el [contrato de Extracción](src/sections/collection/README.md).
No se liberan unidades, diagnostican infecciones, envían correos ni archivan PDF en OpenMRS.
Ver [Extracción y Tamizaje](src/sections/collection/README.md) para organización, mapeo y evidencia.

## Fraccionamiento

Ruta: `/blood-bank/laboratory/fractionation`, con el privilegio
`app:home.bancoSangre.laboratorio.fraccionamiento` y el acceso al módulo existente.
Incluye cola con selección homogénea en lote, árbol por unidad, etiquetas,
volúmenes, revisión y confirmación para ingresar resultados en cuarentena.
Cada fila elegible también permite fraccionar su unidad sin usar la selección
del lote. Dividir queda bloqueado hasta deshacer esa rama; el avance se guarda
al continuar o, de forma opcional, al salir con la X, sin botón Guardar avance
en este flujo. Los demás formularios conservan sus acciones existentes.
La sangre total se divide en plasma líquido y glóbulos rojos, o conserva su
código con menor volumen y genera una fracción pediátrica. Las etiquetas de
los resultados dejan una línea para anotar el volumen a mano. El responsable se
obtiene de la sesión y la caducidad sugerida se puede editar.
Para sangre total de 300 a 400 mL, se verifica el anticoagulante de la bolsa
antes de preparar exclusivamente glóbulos rojos de bajo volumen.
Los catálogos de laboratorio se consultan en OpenMRS.
La configuración y el tratamiento de registros anteriores se documentan en
[Fraccionamiento](src/sections/laboratory/fractionation/README.md).
Ver [Fraccionamiento](src/sections/laboratory/fractionation/README.md) para los
contratos propuestos de API/OMOD, referencias aportadas, límites y validación.

## Inventario: ingreso, sellos y eliminación

`/blood-bank/inventory` conserva los privilegios de entrada al módulo y a
Inventario. Las acciones usan permisos independientes de OpenMRS:

| Perfil                  | Acción en Inventario | Privilegio adicional                              |
| ----------------------- | -------------------- | ------------------------------------------------- |
| Banco de Sangre tipo I  | **Ingresar unidad**  | `app:home.bancoSangre.inventario.ingresoUnidades` |
| Banco de Sangre tipo II | **Sello de calidad** | `app:home.bancoSangre.inventario.selloCalidad`    |

Un usuario con ambos permisos puede ver las dos acciones y los tres tipos de
registro. En el perfil tipo I, **Historial de ingresos y actas de eliminación**
permite consultar las recepciones y actas y continuar la revisión de un ingreso.
En el perfil tipo II, el historial permite retomar sellos pendientes y solicitar
reimpresiones.
La API del OMOD valida los permisos de las operaciones.

El filtro de estados de tipo I ofrece Cuarentena, Apta, No apta, En pruebas de
compatibilidad, Reservada para transfusión, Devuelta · En evaluación, No apta
para reemisión y En proceso de eliminación. Al ver todos los estados, las
unidades mantienen la etiqueta de estado que devuelve el inventario.

**Ingresar unidad** permite registrar unidades de origen externo desde
Inventario. El primer paso, **Datos de recepción**, reúne el centro de
procedencia y los datos comunes. **Guardar recepción y continuar** registra la
cabecera **En proceso** en el historial y abre **Hemocomponentes recibidos**.
El mismo usuario puede guardar el avance y retomarlo con **Continuar** en el
historial de la sede. Cada bolsa tiene un código de origen, tipo de
hemocomponente, grupo ABO y factor Rh. El número de documento y las pruebas
de tamizaje marcadas se conservan por bolsa.

Los seis controles calculan el resultado de la revisión. Una respuesta **No**
marca la bolsa como **Rechazada** y exige un motivo. Los controles sin verificar
dejan la bolsa **Observada** si ninguno es negativo. **Terminar ingreso** exige
que cada bolsa esté aceptada o rechazada. La aceptación valida la vigencia y los
datos de almacenamiento. El OMOD incorpora las bolsas aceptadas en el
inventario de Banco de Sangre.

El ingreso requiere el OMOD con los cambios de esquema
`20261129-001-manual-unit-intake` a `20261129-004-manual-unit-intake-screening-doc`.
Las rutas del ingreso se encuentran bajo `/ws/rest/v1/bloodbank/inventory`.

- `GET /intakes` devuelve los centros, el historial y los borradores del usuario.
- `PUT /intakes/{id}/draft` con `step: 1` registra la recepción y guarda el avance.
- `POST /intakes` registra las bolsas en la misma recepción.
- `GET /intakes/{id}/review` y `POST /intakes/{id}/close` permiten revisar y
  terminar una recepción con bolsas registradas.

La sección ofrece búsqueda, filtros
de componente/grupo/estado, selección múltiple y flujos de Sello de calidad y
Eliminar unidades. Cada popup admite selección previa o búsqueda interna.
El sello exige tamizaje original validado no reactivo e inspección manual.
Su popup muestra exclusivamente unidades con estado **Sello pendiente**,
con o sin selección previa. Un resultado reactivo confirmado en repetición
cambia la unidad a **No apta**. La tabla resume el tamizaje sin columna Verificación para sello;
Seleccionar resultados filtrados se conserva únicamente en los popups.
Para el sello de calidad, la primera solicitud de impresión exige confirmación. La reimpresión conserva
el código por unidad y registra selección, justificación, responsable y fecha.
Solo la confirmación de impresión pasa la unidad a `APTO`. Estado operativo y resultado de tamizaje permanecen separados, conforme
al SQL aportado. Eliminar unidades tiene tres pasos: selección, causas (ocho
opciones del BPMN por unidad) y revisión con impresión del acta. Al guardar la
selección, las unidades pasan a En proceso de eliminación. Quitar una unidad
en Causas de eliminación libera el bloqueo y recupera su estado operativo. Al
guardar las causas se registra la fecha y hora y se conservan los nombres
de las personas designadas y del operador de sesión. El registro final del
acta EG010-FR02 retira las unidades del stock activo y conserva su historial.

El historial presenta los estados En proceso y Completado, y permite retomar
procesos y consultar o imprimir actas. Las unidades en eliminación quedan
bloqueadas para otras salidas mientras continúe el proceso.
El OMOD guarda el
sello y el proceso de eliminación por unidad. Ver
[Inventario](src/sections/inventory/README.md) para los contratos y límites de
impresión.

Los botones de imprimir acta/sellos usan el estilo azul `ghost` con icono y
se sitúan en el pie izquierdo de Inventario, también en el detalle histórico.
El helper de impresión de Banco de Sangre usa el renderer cliente compartido con
el shell para preparar un árbol temporal desconectado del DOM y lo desmonta antes
de imprimir. Evita depender de internals de depuración de React al combinar el
ESM de desarrollo con el shell de producción. No cambia componentes globales,
estados de unidades ni las reglas de confirmación del sello.
El formato de selección usa este helper con su propia hoja de estilos A4 y
muestra un aviso si falla la impresión.

## Parametrización del Banco de Sangre

- Ruta `/blood-bank/settings`. La navegación y el acceso directo requieren
  `app:home.bancoSangre.parametrizacion` además de `app:home.bancoSangre`.
  Registre el nuevo privilegio en OpenMRS y agréguelo al rol a cargo de
  administrar el banco. La designación de un firmante se hace por persona.
- La anticipación de los avisos de vencimiento acepta de 1 a 365 días. El valor
  inicial es `dashboardExpiryWarningDays` o 7 si el desplegado no lo define. El
  mismo valor se aplica en Inicio e Inventario. Las fechas de caducidad de las
  unidades se conservan como registros operativos.
- Inventario presenta tarjetas con el total en almacén y el número de unidades
  aptas, vigentes y libres de reserva por hemocomponente. En Parametrización se
  puede elegir cuáles se muestran. Por defecto aparecen todos. Se distribuyen
  en una fila hasta seis tarjetas o en dos filas a partir de siete cuando hay
  espacio suficiente. En pantallas estrechas pasan a filas adicionales sin
  desplazamiento interno. Una selección vacía oculta las tarjetas. Cada tarjeta
  usa el filtro de hemocomponente de la tabla. Parametrización permite
  definir un mínimo por componente con un número entero a partir de cero. La
  tarjeta indica **Stock bajo** si el disponible queda por debajo de ese mínimo.
  Un campo vacío deja la alerta desactivada para ese componente.
- Inventario muestra los totales de almacén, cuarentena y unidades aptas en el
  encabezado. El acordeón de tarjetas empieza abierto. Al plegarlo sigue
  visible el número de componentes con stock bajo entre las tarjetas
  configuradas y el selector conserva el filtro activo.
- Los firmantes del acta se buscan por nombre y apellido en OpenMRS. La búsqueda
  usa REST `GET /ws/rest/v1/person?q=...` y requiere `Get People` en el backend.
  La pantalla guarda el UUID de la persona elegida y verifica su nombre en
  `GET /ws/rest/v1/person/{uuid}`. Si falla la búsqueda, muestra un aviso y
  conserva la designación. Cada acta conserva los nombres registrados durante el
  procedimiento.
- Parametrización usa `/ws/rest/v1/bloodbank/settings` para cargar y guardar la
  configuración de la sede activa con control de revisión.

Otros parámetros a evaluar son mínimos de stock desglosados por ABO/Rh,
plazo de entrega de resultados y series documentales por banco. Los catálogos
de OpenMRS que ya se configuran en extracción y laboratorio son candidatos
para administración centralizada. La vigencia clínica, la compatibilidad y el
tamizaje requieren reglas versionadas y revisadas antes de ofrecer su edición.

## Desarrollo integrado con OpenMRS

Después de preparar el SPA según el README principal:

```bash
SIHSALUS_DEV_APPS=esm-blood-bank-app yarn start
```

El usuario de pruebas necesita el privilegio `app:home.bancoSangre`.
Tras cambiar `src/routes.json`, vuelve a ejecutar `yarn assemble` y reinicia `yarn start` para registrar el nuevo slot. Prueba la barra compartida en `http://localhost:8080/openmrs/spa/blood-bank` con un usuario de pruebas autorizado.

El cliente HMR de la versión local de Rspack falla al cargar este ESM (`setLogLevel`). Por ahora, `rspack.config.js` desactiva solo ese cliente para Banco de Sangre: el servidor recompila los cambios, pero debes recargar el navegador manualmente. Reinicia `yarn start` después de cambiar esta configuración.

Los bundles de desarrollo se escriben en `node_modules/.cache/blood-bank-dev`,
separados de `dist`, que sigue reservado para la compilación de producción y el
ensamblado de la SPA. Así, ejecutar `build` mientras está abierto `yarn start` no
elimina los chunks que necesita el servidor. En desarrollo se envía
`Cache-Control: no-store`; se mantienen CORS y la recarga manual. Al aplicar un
cambio de configuración hay que reiniciar el servidor de desarrollo. Un servidor
iniciado antes de esta separación puede seguir solicitando archivos eliminados;
reiniciarlo y recargar la página recupera el módulo.

## Verificación

```bash
corepack yarn workspace @sihsalus/esm-blood-bank-app lint
corepack yarn workspace @sihsalus/esm-blood-bank-app typescript
corepack yarn workspace @sihsalus/esm-blood-bank-app test
corepack yarn workspace @sihsalus/esm-blood-bank-app build
```
