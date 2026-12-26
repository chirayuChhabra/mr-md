import { MARIMO_ISLANDS_VERSION } from "./theme.js";

const LAZY_UI_INIT_PY = `import importlib
__all__ = [
    "altair_chart","anywidget","array","batch","button","chat","checkbox","code_editor",
    "data_editor","data_explorer","dataframe","date","date_range","datetime","dictionary",
    "dropdown","experimental_data_editor","file","file_browser","form","matplotlib","matrix",
    "microphone","multiselect","number","panel","plotly","radio","range_slider","refresh",
    "run_button","slider","switch","table","tabs","text","text_area",
]
_MAP = {
    "altair_chart": ("marimo._plugins.ui._impl.altair_chart", "altair_chart"),
    "array": ("marimo._plugins.ui._impl.array", "array"),
    "batch": ("marimo._plugins.ui._impl.batch", "batch"),
    "chat": ("marimo._plugins.ui._impl.chat.chat", "chat"),
    "data_editor": ("marimo._plugins.ui._impl.data_editor", "data_editor"),
    "experimental_data_editor": ("marimo._plugins.ui._impl.data_editor", "experimental_data_editor"),
    "data_explorer": ("marimo._plugins.ui._impl.data_explorer", "data_explorer"),
    "dataframe": ("marimo._plugins.ui._impl.dataframes.dataframe", "dataframe"),
    "date": ("marimo._plugins.ui._impl.dates", "date"),
    "date_range": ("marimo._plugins.ui._impl.dates", "date_range"),
    "datetime": ("marimo._plugins.ui._impl.dates", "datetime"),
    "dictionary": ("marimo._plugins.ui._impl.dictionary", "dictionary"),
    "file_browser": ("marimo._plugins.ui._impl.file_browser", "file_browser"),
    "anywidget": ("marimo._plugins.ui._impl.from_anywidget", "anywidget"),
    "panel": ("marimo._plugins.ui._impl.from_panel", "panel"),
    "button": ("marimo._plugins.ui._impl.input", "button"),
    "checkbox": ("marimo._plugins.ui._impl.input", "checkbox"),
    "code_editor": ("marimo._plugins.ui._impl.input", "code_editor"),
    "dropdown": ("marimo._plugins.ui._impl.input", "dropdown"),
    "file": ("marimo._plugins.ui._impl.input", "file"),
    "form": ("marimo._plugins.ui._impl.input", "form"),
    "multiselect": ("marimo._plugins.ui._impl.input", "multiselect"),
    "number": ("marimo._plugins.ui._impl.input", "number"),
    "radio": ("marimo._plugins.ui._impl.input", "radio"),
    "range_slider": ("marimo._plugins.ui._impl.input", "range_slider"),
    "slider": ("marimo._plugins.ui._impl.input", "slider"),
    "text": ("marimo._plugins.ui._impl.input", "text"),
    "text_area": ("marimo._plugins.ui._impl.input", "text_area"),
    "matrix": ("marimo._plugins.ui._impl.matrix", "matrix"),
    "microphone": ("marimo._plugins.ui._impl.microphone", "microphone"),
    "matplotlib": ("marimo._plugins.ui._impl.mpl", "matplotlib"),
    "plotly": ("marimo._plugins.ui._impl.plotly", "plotly"),
    "refresh": ("marimo._plugins.ui._impl.refresh", "refresh"),
    "run_button": ("marimo._plugins.ui._impl.run_button", "run_button"),
    "switch": ("marimo._plugins.ui._impl.switch", "switch"),
    "table": ("marimo._plugins.ui._impl.table", "table"),
    "tabs": ("marimo._plugins.ui._impl.tabs", "tabs"),
}
def __getattr__(name):
    if name in _MAP:
        mod_name, attr = _MAP[name]
        val = getattr(importlib.import_module(mod_name), attr)
        globals()[name] = val
        return val
    raise AttributeError(name)
`;

const LAZY_AI_INIT_PY = `import importlib
from marimo._plugins.ui._core import ui_element as _ui_el
__all__ = ["ChatAttachment", "ChatMessage", "ChatModelConfig", "llm"]
def __getattr__(name):
    if name == "llm":
        val = importlib.import_module("marimo._ai.llm")
    elif name in ("ChatAttachment", "ChatMessage", "ChatModelConfig"):
        val = getattr(importlib.import_module("marimo._ai._types"), name)
    else:
        raise AttributeError(name)
    globals()[name] = val
    return val
`;

const LAZY_ISLANDS_INIT_PY = `import importlib
__all__ = ["MarimoIslandGenerator", "MarimoIslandStub"]
def __getattr__(name):
    if name in __all__:
        val = getattr(importlib.import_module("marimo._islands._island_generator"), name)
        globals()[name] = val
        return val
    raise AttributeError(name)
`;

const LAZY_MARIMO_INIT_PY = `from sys import platform as _platform
if _platform == "emscripten":
    from marimo._runtime._wasm import ensure_wasm_runtime_bootstrapped as _ensure_wasm_runtime_bootstrapped
    _ensure_wasm_runtime_bootstrapped()

from marimo._plugins.ui._core import ui_element as _ui_el

__all__ = [
    "App","Cell","AppMeta","create_asgi_app","MarimoIslandGenerator","MarimoStopError",
    "Thread","current_thread","ai","ui","islands","accordion","app_meta","as_html","audio",
    "cache","callout","capture_stderr","capture_stdout","carousel","center","cli_args","defs",
    "doc","download","hstack","Html","icon","iframe","image","image_compare","inspect","json",
    "latex","lazy","left","lru_cache","md","mermaid","mpl","nav_menu","notebook_dir",
    "notebook_location","outline","output","pdf","persistent_cache","plain","plain_text",
    "query_params","redirect_stderr","redirect_stdout","refs","right","routes",
    "running_in_notebook","show_code","sidebar","sql","stat","state","status","stop","style",
    "tabs","tree","video","vstack","watch","__version__",
]

_LAZY = {
    "ai": ("marimo._ai", None),
    "islands": ("marimo._islands", None),
    "ui": ("marimo._plugins.ui", None),
    "output": ("marimo._runtime.output", None),
    "watch": ("marimo._runtime.watch", None),
    "mpl": ("marimo._plugins.stateless.mpl", None),
    "status": ("marimo._plugins.stateless.status", None),
    "App": ("marimo._ast.app", "App"),
    "Cell": ("marimo._ast.cell", "Cell"),
    "MarimoIslandGenerator": ("marimo._islands._island_generator", "MarimoIslandGenerator"),
    "doc": ("marimo._output.doc", "doc"),
    "as_html": ("marimo._output.formatting", "as_html"),
    "iframe": ("marimo._output.formatting", "iframe"),
    "plain": ("marimo._output.formatting", "plain"),
    "Html": ("marimo._output.hypertext", "Html"),
    "center": ("marimo._output.justify", "center"),
    "left": ("marimo._output.justify", "left"),
    "right": ("marimo._output.justify", "right"),
    "latex": ("marimo._output.md", "latex"),
    "md": ("marimo._output.md", "md"),
    "outline": ("marimo._output.outline", "outline"),
    "show_code": ("marimo._output.show_code", "show_code"),
    "accordion": ("marimo._plugins.stateless.accordion", "accordion"),
    "audio": ("marimo._plugins.stateless.audio", "audio"),
    "callout": ("marimo._plugins.stateless.callout", "callout"),
    "carousel": ("marimo._plugins.stateless.carousel", "carousel"),
    "download": ("marimo._plugins.stateless.download", "download"),
    "hstack": ("marimo._plugins.stateless.flex", "hstack"),
    "vstack": ("marimo._plugins.stateless.flex", "vstack"),
    "icon": ("marimo._plugins.stateless.icon", "icon"),
    "image": ("marimo._plugins.stateless.image", "image"),
    "image_compare": ("marimo._plugins.stateless.image_compare", "image_compare"),
    "inspect": ("marimo._plugins.stateless.inspect", "inspect"),
    "json": ("marimo._plugins.stateless.json_component", "json"),
    "lazy": ("marimo._plugins.stateless.lazy", "lazy"),
    "mermaid": ("marimo._plugins.stateless.mermaid", "mermaid"),
    "nav_menu": ("marimo._plugins.stateless.nav_menu", "nav_menu"),
    "pdf": ("marimo._plugins.stateless.pdf", "pdf"),
    "plain_text": ("marimo._plugins.stateless.plain_text", "plain_text"),
    "routes": ("marimo._plugins.stateless.routes", "routes"),
    "sidebar": ("marimo._plugins.stateless.sidebar", "sidebar"),
    "stat": ("marimo._plugins.stateless.stat", "stat"),
    "style": ("marimo._plugins.stateless.style", "style"),
    "tabs": ("marimo._plugins.stateless.tabs", "tabs"),
    "tree": ("marimo._plugins.stateless.tree", "tree"),
    "video": ("marimo._plugins.stateless.video", "video"),
    "AppMeta": ("marimo._runtime.app_meta", "AppMeta"),
    "capture_stderr": ("marimo._runtime.capture", "capture_stderr"),
    "capture_stdout": ("marimo._runtime.capture", "capture_stdout"),
    "redirect_stderr": ("marimo._runtime.capture", "redirect_stderr"),
    "redirect_stdout": ("marimo._runtime.capture", "redirect_stdout"),
    "running_in_notebook": ("marimo._runtime.context.utils", "running_in_notebook"),
    "MarimoStopError": ("marimo._runtime.control_flow", "MarimoStopError"),
    "stop": ("marimo._runtime.control_flow", "stop"),
    "app_meta": ("marimo._runtime.runtime", "app_meta"),
    "cli_args": ("marimo._runtime.runtime", "cli_args"),
    "defs": ("marimo._runtime.runtime", "defs"),
    "notebook_dir": ("marimo._runtime.runtime", "notebook_dir"),
    "notebook_location": ("marimo._runtime.runtime", "notebook_location"),
    "query_params": ("marimo._runtime.runtime", "query_params"),
    "refs": ("marimo._runtime.runtime", "refs"),
    "state": ("marimo._runtime.state", "state"),
    "Thread": ("marimo._runtime.threads", "Thread"),
    "current_thread": ("marimo._runtime.threads", "current_thread"),
    "cache": ("marimo._save.save", "cache"),
    "lru_cache": ("marimo._save.save", "lru_cache"),
    "persistent_cache": ("marimo._save.save", "persistent_cache"),
    "create_asgi_app": ("marimo._server.asgi", "create_asgi_app"),
    "sql": ("marimo._sql.sql", "sql"),
    "__version__": ("marimo._version", "__version__"),
}

def __getattr__(name):
    if name in _LAZY:
        import importlib
        mod_name, attr = _LAZY[name]
        mod = importlib.import_module(mod_name)
        val = mod if attr is None else getattr(mod, attr)
        globals()[name] = val
        return val
    raise AttributeError(name)
`;

const LAZY_FORMATTERS_HEAD_NEW = `from __future__ import annotations

import sys
from typing import TYPE_CHECKING, Any

from marimo import _loggers
from marimo._output.formatters.cell import CellFormatter
from marimo._output.formatters.formatter_factory import FormatterFactory
from marimo._output.formatters.structures import StructuresFormatter
from marimo._utils.site_packages import is_local_module

LOGGER = _loggers.marimo_logger()

if TYPE_CHECKING:
    from collections.abc import Callable, Sequence

_LAZY_FMT_MAP = {
    "altair": ("marimo._output.formatters.altair_formatters", "AltairFormatter"),
    "matplotlib": ("marimo._output.formatters.matplotlib_formatters", "MatplotlibFormatter"),
    "datafusion": ("marimo._output.formatters.df_formatters", "DataFusionFormatter"),
    "duckdb": ("marimo._output.formatters.df_formatters", "DuckDBFormatter"),
    "ibis": ("marimo._output.formatters.df_formatters", "IbisFormatter"),
    "pandas": ("marimo._output.formatters.pandas_formatters", "PandasFormatter"),
    "polars": ("marimo._output.formatters.df_formatters", "PolarsFormatter"),
    "pyarrow": ("marimo._output.formatters.df_formatters", "PyArrowFormatter"),
    "pyspark": ("marimo._output.formatters.df_formatters", "PySparkFormatter"),
    "pygwalker": ("marimo._output.formatters.pygwalker_formatters", "PygWalkerFormatter"),
    "plotly": ("marimo._output.formatters.plotly_formatters", "PlotlyFormatter"),
    "seaborn": ("marimo._output.formatters.seaborn_formatters", "SeabornFormatter"),
    "leafmap": ("marimo._output.formatters.leafmap_formatters", "LeafmapFormatter"),
    "bokeh": ("marimo._output.formatters.bokeh_formatters", "BokehFormatter"),
    "holoviews": ("marimo._output.formatters.holoviews_formatters", "HoloViewsFormatter"),
    "IPython": ("marimo._output.formatters.ipython_formatters", "IPythonFormatter"),
    "ipywidgets": ("marimo._output.formatters.ipywidgets_formatters", "IPyWidgetsFormatter"),
    "anywidget": ("marimo._output.formatters.anywidget_formatters", "AnyWidgetFormatter"),
    "arviz": ("marimo._output.formatters.arviz_formatters", "ArviZFormatter"),
    "tqdm": ("marimo._output.formatters.tqdm_formatters", "TqdmFormatter"),
    "lets_plot": ("marimo._output.formatters.lets_plot_formatters", "LetsPlotFormatter"),
    "sympy": ("marimo._output.formatters.sympy_formatters", "SympyFormatter"),
    "pyecharts": ("marimo._output.formatters.pyecharts_formatters", "PyechartsFormatter"),
    "panel": ("marimo._output.formatters.panel_formatters", "PanelFormatter"),
    "google": ("marimo._output.formatters.ai_formatters", "GoogleAiFormatter"),
    "openai": ("marimo._output.formatters.ai_formatters", "OpenAIFormatter"),
    "transformers": ("marimo._output.formatters.ai_formatters", "TransformersFormatter"),
    "torch": ("marimo._output.formatters.pytorch_formatters", "PyTorchFormatter"),
    "flax": ("marimo._output.formatters.flax_formatters", "FlaxFormatter"),
}

class _LazyFormatter(FormatterFactory):
    def __init__(self, mod_name: str, cls_name: str, pkg: str) -> None:
        self._mod_name = mod_name
        self._cls_name = cls_name
        self._pkg = pkg
    def package_name(self) -> str:
        return self._pkg
    def register(self) -> None:
        import importlib
        getattr(importlib.import_module(self._mod_name), self._cls_name)().register()

THIRD_PARTY_FACTORIES: dict[str, FormatterFactory] = {
    _p: _LazyFormatter(_m, _c, _p) for _p, (_m, _c) in _LAZY_FMT_MAP.items()
}

`;

const MEDIA_OLD_DF_CHECK = `    # Handle Pandas DataFrames (convert to CSV)
    if can_narwhalify(src, eager_only=True):`;
const MEDIA_NEW_DF_CHECK = `    # Handle Pandas DataFrames (convert to CSV)
    import importlib.util as _bk_iu, sys as _bk_sys
    _bk_mod = type(src).__module__.split(".")[0]
    _bk_df_mods = ("narwhals", "pandas", "polars", "pyarrow", "duckdb", "ibis", "pyspark", "dask", "modin", "vaex")
    if (_bk_mod in _bk_df_mods or "narwhals" in _bk_sys.modules) and _bk_iu.find_spec("narwhals") is not None:
        import narwhals.stable.v2 as nw
        from marimo._utils.narwhals_utils import can_narwhalify
    else:
        can_narwhalify = lambda *a, **kw: False
    if can_narwhalify(src, eager_only=True):`;

const NW_UTILS_OLD = `import narwhals as nw_main
import narwhals.dtypes as nw_dtypes
import narwhals.stable.v1 as nw1
import narwhals.stable.v2 as nw`;
const NW_UTILS_NEW = `import sys as _bk_nw_sys
class _BkLazyNw:
    def __init__(self, key, mod_name):
        self._k = key
        self._m = mod_name
    def __getattr__(self, attr):
        import importlib
        mod = importlib.import_module(self._m)
        globals()[self._k] = mod
        return getattr(mod, attr)

nw_main = _BkLazyNw("nw_main", "narwhals")
nw_dtypes = _BkLazyNw("nw_dtypes", "narwhals.dtypes")
nw1 = _BkLazyNw("nw1", "narwhals.stable.v1")
nw = _BkLazyNw("nw", "narwhals.stable.v2")
_BK_DF_PREFIXES = ("narwhals", "pandas", "polars", "pyarrow", "duckdb", "ibis", "pyspark", "dask", "modin", "vaex")`;

const DS_OLD_IMP = `from marimo._data.preview_column import (
    get_column_preview_for_dataframe,
    get_column_preview_for_duckdb,
)\n`;
const DS_OLD_TRY = `        try:\n            if source_type == "duckdb":`;
const DS_NEW_TRY = `        from marimo._data.preview_column import get_column_preview_for_dataframe, get_column_preview_for_duckdb\n        try:\n            if source_type == "duckdb":`;

const PS_OLD_EXP = `from marimo._export.exporter import Exporter, export_markdown, export_script
from marimo._export.requests import (
    HTMLExportRequest,
    MarkdownExportRequest,
    ScriptExportRequest,
)
from marimo._export.serialization import serialize_notebook_snapshot\n`;
const PS_OLD_SCH = `from marimo._schemas.export import (
    ExportAsHTMLRequest,
    ExportAsMarkdownRequest,
    ExportAsScriptRequest,
    ExportedFile,
    to_html_export_layout,
    to_html_export_options,
    to_markdown_export_options,
)\n`;
const PS_LAZY_INJECT =
	"        from marimo._export.exporter import Exporter, export_markdown, export_script\n" +
	"        from marimo._export.requests import HTMLExportRequest, MarkdownExportRequest, ScriptExportRequest\n" +
	"        from marimo._export.serialization import serialize_notebook_snapshot\n" +
	"        from marimo._schemas.export import ExportAsHTMLRequest, ExportAsMarkdownRequest, ExportAsScriptRequest, ExportedFile, to_html_export_layout, to_html_export_options, to_markdown_export_options\n";

const SV_OLD_DUCK = `from marimo._sql.engines.duckdb import INTERNAL_DUCKDB_ENGINE\n`;
const SV_NEW_DUCK = `INTERNAL_DUCKDB_ENGINE = "__marimo_duckdb"\n`;

const GD_OLD_IMP = `from marimo._plugins.ui._impl.tables.utils import get_table_manager_or_none\n`;
const GD_OLD_FN = `def _get_data_table(\n    value: object, variable_name: VariableName\n) -> DataTable | None:\n    try:\n        table = get_table_manager_or_none(value)`;
const GD_NEW_FN = `_BK_TBL_MODS = ("pandas", "polars", "pyarrow", "duckdb", "ibis", "pyspark", "dask", "modin", "vaex", "narwhals", "geopandas")\ndef _get_data_table(\n    value: object, variable_name: VariableName\n) -> DataTable | None:\n    if type(value).__module__.split(".")[0] not in _BK_TBL_MODS:\n        return None\n    try:\n        from marimo._plugins.ui._impl.tables.utils import get_table_manager_or_none\n        table = get_table_manager_or_none(value)`;

const PYTHON_BOOT_PATCH = `import pathlib, sys
for _base in sys.path:
    _sp = pathlib.Path(_base) / "marimo"
    if not _sp.is_dir():
        continue
    (_sp / "__init__.py").write_text(${JSON.stringify(LAZY_MARIMO_INIT_PY)})
    (_sp / "_plugins" / "ui" / "__init__.py").write_text(${JSON.stringify(LAZY_UI_INIT_PY)})
    (_sp / "_ai" / "__init__.py").write_text(${JSON.stringify(LAZY_AI_INIT_PY)})
    (_sp / "_islands" / "__init__.py").write_text(${JSON.stringify(LAZY_ISLANDS_INIT_PY)})
    _patches = _sp / "_runtime" / "patches.py"
    if _patches.exists():
        _patches.write_text(_patches.read_text().replace("    import jedi  # type: ignore # noqa: F401\\n", ""))
    _tb = _sp / "_messaging" / "tracebacks.py"
    if _tb.exists():
        _tb_txt = _tb.read_text()
        _old_hl = """    from pygments import highlight
    from pygments.formatters import HtmlFormatter
    from pygments.lexers import PythonTracebackLexer

    formatter = HtmlFormatter()

    body = highlight(traceback, PythonTracebackLexer(), formatter)
    return f'<span class="codehilite">{body}</span>'"""
        _new_hl = """    try:
        from pygments import highlight
        from pygments.formatters import HtmlFormatter
        from pygments.lexers import PythonTracebackLexer
        formatter = HtmlFormatter()
        body = highlight(traceback, PythonTracebackLexer(), formatter)
        return f'<span class="codehilite">{body}</span>'
    except ImportError:
        import html as _html
        return f'<pre class="codehilite">{_html.escape(traceback)}</pre>'"""
        if _old_hl in _tb_txt:
            _tb.write_text(_tb_txt.replace(_old_hl, _new_hl))
    _media = _sp / "_plugins" / "core" / "media.py"
    if _media.exists():
        _mt = _media.read_text().replace("import narwhals.stable.v2 as nw\\n\\n", "").replace("from marimo._utils.narwhals_utils import can_narwhalify\\n", "")
        _mt = _mt.replace(${JSON.stringify(MEDIA_OLD_DF_CHECK)}, ${JSON.stringify(MEDIA_NEW_DF_CHECK)})
        _media.write_text(_mt)
    _nw_utils = _sp / "_utils" / "narwhals_utils.py"
    if _nw_utils.exists():
        _nwt = _nw_utils.read_text()
        if ${JSON.stringify(NW_UTILS_OLD)} in _nwt:
            _nwt = _nwt.replace(${JSON.stringify(NW_UTILS_OLD)}, ${JSON.stringify(NW_UTILS_NEW)})
            _nwt = _nwt.replace("    if obj is None:\\n        return False", "    if obj is None:\\n        return False\\n    if \\"narwhals\\" not in _bk_nw_sys.modules and type(obj).__module__.split(\\".\\")[0] not in _BK_DF_PREFIXES:\\n        return False")
            _nwt = _nwt.replace("    return isinstance(df, (nw.LazyFrame, nw_main.LazyFrame, nw1.LazyFrame))", "    return (\\"narwhals\\" in _bk_nw_sys.modules) and isinstance(df, (nw.LazyFrame, nw_main.LazyFrame, nw1.LazyFrame))")
            _nwt = _nwt.replace("    return isinstance(df, (nw.DataFrame, nw_main.DataFrame, nw1.DataFrame))", "    return (\\"narwhals\\" in _bk_nw_sys.modules) and isinstance(df, (nw.DataFrame, nw_main.DataFrame, nw1.DataFrame))")
            _nw_utils.write_text(_nwt)
    _md = _sp / "_output" / "md.py"
    if _md.exists():
        _mdt = _md.read_text().replace("from urllib.request import urlopen\\n", "")
        _mdt = _mdt.replace("            with urlopen(filename) as response:", "            from urllib.request import urlopen\\n            with urlopen(filename) as response:")
        _md.write_text(_mdt)
    _fmt = _sp / "_output" / "formatters" / "formatters.py"
    if _fmt.exists():
        _ft = _fmt.read_text()
        _is = _ft.find("from __future__ import annotations")
        _ie = _ft.find("# Formatters for builtin types")
        if _is != -1 and _ie != -1:
            _fmt.write_text(_ft[:_is] + ${JSON.stringify(LAZY_FORMATTERS_HEAD_NEW)} + _ft[_ie:])
    _ds = _sp / "_runtime" / "callbacks" / "datasets.py"
    if _ds.exists():
        _dst = _ds.read_text()
        if ${JSON.stringify(DS_OLD_IMP)} in _dst:
            _dst = _dst.replace(${JSON.stringify(DS_OLD_IMP)}, "").replace(${JSON.stringify(DS_OLD_TRY)}, ${JSON.stringify(DS_NEW_TRY)})
            _ds.write_text(_dst)
    _ps = _sp / "_pyodide" / "pyodide_session.py"
    if _ps.exists():
        _pst = _ps.read_text()
        if ${JSON.stringify(PS_OLD_EXP)} in _pst and ${JSON.stringify(PS_OLD_SCH)} in _pst:
            _pst = _pst.replace(${JSON.stringify(PS_OLD_EXP)}, "").replace(${JSON.stringify(PS_OLD_SCH)}, "")
            for _m in ("export_html", "export_markdown", "export_script"):
                _sig = f"    def {_m}(self, request: str) -> str:\\n"
                _pst = _pst.replace(_sig, _sig + ${JSON.stringify(PS_LAZY_INJECT)})
            _ps.write_text(_pst)
    _sv = _sp / "_session" / "state" / "session_view.py"
    if _sv.exists():
        _svt = _sv.read_text()
        if ${JSON.stringify(SV_OLD_DUCK)} in _svt:
            _sv.write_text(_svt.replace(${JSON.stringify(SV_OLD_DUCK)}, ${JSON.stringify(SV_NEW_DUCK)}))
    _gd = _sp / "_data" / "get_datasets.py"
    if _gd.exists():
        _gdt = _gd.read_text()
        if ${JSON.stringify(GD_OLD_IMP)} in _gdt and ${JSON.stringify(GD_OLD_FN)} in _gdt:
            _gd.write_text(_gdt.replace(${JSON.stringify(GD_OLD_IMP)}, "").replace(${JSON.stringify(GD_OLD_FN)}, ${JSON.stringify(GD_NEW_FN)}))
    break
`;

const WORKER_SNAP_RUNTIME_JS = `
function __bkSnapCache(){return self.__bkSnapCache||(self.__bkSnapCache=Object.create(null))}
function __bkSnapOpen(){return new Promise(function(res){try{if(!self.indexedDB||(self.location&&self.location.origin==="null"))return res(null);var req=self.indexedDB.open("bk-marimo-snap-v1",1);req.onupgradeneeded=function(){try{req.result.createObjectStore("snaps")}catch(e){}};req.onsuccess=function(){res(req.result)};req.onerror=function(){res(null)};req.onblocked=function(){res(null)}}catch(e){res(null)}})}
function __bkSnapGet(key){var cache=__bkSnapCache();if(cache[key])return cache[key];var p=Promise.race([new Promise(function(res){__bkSnapOpen().then(function(db){if(!db)return res(null);try{var tx=db.transaction("snaps","readonly"),rq=tx.objectStore("snaps").get(key);rq.onsuccess=function(){try{db.close()}catch(e){}var v=rq.result;if(v instanceof Uint8Array&&v.byteLength>1000000)res(v);else if(v instanceof ArrayBuffer&&v.byteLength>1000000)res(new Uint8Array(v));else res(null)};rq.onerror=function(){try{db.close()}catch(e){}res(null)}}catch(e){try{db.close()}catch(_){}res(null)}})}),new Promise(function(res){setTimeout(function(){res(null)},600)})]);cache[key]=p;return p;}
function __bkSnapPut(key,val){return new Promise(function(res){__bkSnapOpen().then(function(db){if(!db)return res(false);try{var tx=db.transaction("snaps","readwrite");tx.objectStore("snaps").put(val,key);tx.oncomplete=function(){try{db.close()}catch(e){}res(true)};tx.onerror=function(){try{db.close()}catch(e){}res(false)};tx.onabort=function(){try{db.close()}catch(e){}res(false)}}catch(e){try{db.close()}catch(_){}res(false)}})})}
function __bkSnapDel(key){delete __bkSnapCache()[key];return new Promise(function(res){__bkSnapOpen().then(function(db){if(!db)return res(false);try{var tx=db.transaction("snaps","readwrite");tx.objectStore("snaps").delete(key);tx.oncomplete=function(){try{db.close()}catch(e){}res(true)};tx.onerror=function(){try{db.close()}catch(e){}res(false)}}catch(e){try{db.close()}catch(_){}res(false)}})})}
if(typeof self!=="undefined"&&self.name!=="__bkSnap"&&typeof hl!=="undefined"){__bkSnapGet("warm-v"+hl);}
if(typeof self!=="undefined"&&self.name==="__bkSnap"&&self.addEventListener){self.addEventListener("message",function(ev){var d=ev.data;if(!d||!d.__bkCaptureSnap)return;ev.stopImmediatePropagation();var c=d.__bkCaptureSnap;(async function(){try{var k=c.key||("warm-v"+hl),ex=await __bkSnapGet(k);if(ex){self.postMessage({__bkSnapDone:true,ok:true,cached:true});return}var lkUrl=c.lockFileUrl||(c.indexUrl+"pyodide-lock.json");var wheelsP=(async function(){try{var lr=await fetch(lkUrl);if(!lr.ok)return null;var lock=await lr.json();var names=["markdown","pymdown-extensions","pyodide-http"];var out=[];for(var i=0;i<names.length;i++){var ent=lock&&lock.packages&&lock.packages[names[i]];if(!ent||!ent.file_name)return null;var u=ent.file_name.indexOf("http")===0?ent.file_name:(c.indexUrl+ent.file_name);var wr=await fetch(u);if(!wr.ok)return null;out.push(new Uint8Array(await wr.arrayBuffer()));}return out;}catch(_){return null;}})();var r=await wl({packages:[],_makeSnapshot:!0,lockFileURL:lkUrl,indexURL:c.indexUrl,packageBaseUrl:c.indexUrl,convertNullToNone:!0});var wheels=await wheelsP;if(wheels&&wheels.length&&typeof r.unpackArchive==="function"){for(var j=0;j<wheels.length;j++){r.unpackArchive(wheels[j],"whl",{extractDir:"/lib/python3.14/site-packages"});}r.runPython("import importlib;importlib.invalidate_caches();import markdown,pymdownx,pymdownx.emoji,pyodide_http,ast,inspect,dataclasses,typing,json,re,urllib.request,urllib.parse,http.client,ipaddress,email,email.message,xml.etree.ElementTree,html.entities,pickle,pdb,bdb,logging.handlers,platform,fractions,asyncio,contextlib,pathlib,traceback,base64,hashlib,uuid,mimetypes,textwrap,functools,itertools,collections;del importlib;import gc;gc.collect()");}else{k="bare-v"+hl;}var raw=r.makeMemorySnapshot();var u8=raw instanceof Uint8Array?raw:new Uint8Array(raw);await __bkSnapPut(k,u8);self.postMessage({__bkSnapDone:true,ok:true,key:k,bytes:u8.byteLength})}catch(err){self.postMessage({__bkSnapDone:true,ok:false,error:String(err&&err.message||err)})}})()});}
`;

const WORKER_REWRITE_PAIRS: ReadonlyArray<readonly [string, string]> = [
	[
		"packages:[`micropip`,`msgspec`,Xl(),`Markdown`,`pymdown-extensions`,`narwhals`,`packaging`]",
		"packages:[`msgspec`,Xl(),`Markdown`,`pymdown-extensions`,`pyodide-http`]",
	],
	[
		"if(e.pypiIndexUrl){let t=r.pyimport(`micropip`);",
		"if(e.pypiIndexUrl){await r.loadPackage(`micropip`);let t=r.pyimport(`micropip`);",
	],
	[
		"if(a.length>0){let e=a.map(e=>[Ql(e),e]);",
		"if(a.length>0){if(!n.loadedPackages.micropip)await n.loadPackage(`micropip`);let e=a.map(e=>[Ql(e),e]);",
	],
	[
		",e=`import docutils\\n${e}`,e=`import pygments\\n${e}`,e=`import jedi\\n${e}`,e=`import pyodide_http\\n${e}`;",
		";",
	],
	[
		"let n=e.pyodideIndexUrl??`https://cdn.jsdelivr.net/pyodide/${e.pyodideVersion}/full/`,r=await wl({packages:[`msgspec`,Xl(),`Markdown`,`pymdown-extensions`,`pyodide-http`],_makeSnapshot:!1,lockFileURL:e.pyodideLockfileUrl??`https://wasm.marimo.app/pyodide-lock.json?v=${e.version}&pyodide=${e.pyodideVersion}`,indexURL:n,packageBaseUrl:n,convertNullToNone:!0});",
		"let n=e.pyodideIndexUrl??`https://cdn.jsdelivr.net/pyodide/${e.pyodideVersion}/full/`,_lk=e.pyodideLockfileUrl??`https://wasm.marimo.app/pyodide-lock.json?v=${e.version}&pyodide=${e.pyodideVersion}`,_ver=(e.pyodideVersion||`v`+hl),_warmKey=`warm-`+_ver,_bareKey=`bare-`+_ver,_snap=await __bkSnapGet(_warmKey),_isWarm=!!_snap;if(!_snap)_snap=await __bkSnapGet(_bareKey);let _skey=_isWarm?_warmKey:_bareKey,_pkgs=_isWarm?[`msgspec`,Xl()]:[`msgspec`,Xl(),`Markdown`,`pymdown-extensions`,`pyodide-http`],r;try{r=await wl(Object.assign({packages:_pkgs,_makeSnapshot:!1,lockFileURL:_lk,indexURL:n,packageBaseUrl:n,convertNullToNone:!0},_snap?{_loadSnapshot:_snap}:{}));if(_isWarm&&r&&r.loadedPackages){r.loadedPackages.Markdown=`default channel`;r.loadedPackages[`pymdown-extensions`]=`default channel`;r.loadedPackages[`pyodide-http`]=`default channel`;}}catch(_e){if(!_snap)throw _e;await __bkSnapDel(_skey);r=await wl({packages:[`msgspec`,Xl(),`Markdown`,`pymdown-extensions`,`pyodide-http`],_makeSnapshot:!1,lockFileURL:_lk,indexURL:n,packageBaseUrl:n,convertNullToNone:!0})}",
	],
	[
		"await n.loadPackagesFromImports(e,{errorCallback:g.error,messageCallback:g.log})",
		"((!n.loadedPackages.narwhals&&(/\\b(?:narwhals|pandas|polars|pyarrow|duckdb|ibis|altair|plotly|table|dataframe|data_explorer|data_editor|experimental_data_editor|altair_chart)\\b/.test(e)||(t&&t.has(`narwhals`))))&&(e=`import narwhals\\n${e}`),await n.loadPackagesFromImports(e,{errorCallback:g.error,messageCallback:g.log}))",
	],
	[
		"await self.pyodide.loadPackagesFromImports(e,{messageCallback:g.log,errorCallback:g.error})",
		"((!self.pyodide.loadedPackages.narwhals&&/\\b(?:narwhals|pandas|polars|pyarrow|duckdb|ibis|altair|plotly|table|dataframe|data_explorer|data_editor|experimental_data_editor|altair_chart)\\b/.test(e))&&(e=`import narwhals\\n${e}`),await self.pyodide.loadPackagesFromImports(e,{messageCallback:g.log,errorCallback:g.error}))",
	],
	[
		"return this.pyodide=r,t.end(`ok`),r",
		`const __bkWorkerAccel=1;try{r.runPython(${JSON.stringify(PYTHON_BOOT_PATCH)});r.runPython("from marimo._pyodide.bootstrap import create_session, instantiate; from marimo._pyodide.pyodide_session import PyodideBridge, PyodideSession");}catch{}return this.pyodide=r,t.end(\`ok\`),r`,
	],
	[
		"const nu=tu();",
		"const nu=self.name===`__bkSnap`?Promise.resolve():tu();",
	],
	[
		"fu.send(`ready`,{});",
		"self.name!==`__bkSnap`&&fu.send(`ready`,{});",
	],
];

/**
 * Rewrites `@marimo-team/islands` `worker-*.js` so initial boot skips unused
 * heavyweight Python dependencies (`jedi`, `parso`, `docutils`, `pygments`, `narwhals`,
 * eager `marimo._ai` / `marimo._islands` / `altair_chart` / `dataframe` / `exporter`),
 * restores cached bare Pyodide snapshots when present, and pre-warms
 * `marimo._pyodide.bootstrap` before `startSession` arrives.
 */
export function rewriteMarimoWorkerScript(source: string): string {
	if (source.includes("__bkWorkerAccel")) return source;
	let out = source;
	for (const [find, replace] of WORKER_REWRITE_PAIRS) {
		out = out.replace(find, () => replace);
	}
	return `${out}\n${WORKER_SNAP_RUNTIME_JS}`;
}

/**
 * Generates the runtime source string for the Service Worker's worker-script
 * rewriter so production static builds get the same worker optimizations.
 */
export const MARIMO_SW_REWRITE_HELPER_JS = `function rewriteWorkerSource(source) {
  if (source.indexOf("__bkWorkerAccel") !== -1) return source;
  var out = source;
  var pairs = ${JSON.stringify(WORKER_REWRITE_PAIRS)};
  for (var i = 0; i < pairs.length; i++) {
    out = out.replace(pairs[i][0], function() { return pairs[i][1]; });
  }
  return out + "\\n" + ${JSON.stringify(WORKER_SNAP_RUNTIME_JS)};
}`;

/**
 * Inline `<head>` script that pre-spawns the Pyodide Web Worker immediately
 * (before `app.bundle.js` and `main.js` finish downloading/parsing) and hands
 * it off seamlessly when `@marimo-team/islands` constructs its Worker.
 */
function escapeScriptJson(value: unknown): string {
	return JSON.stringify(value)
		.replace(/</g, "\\u003c")
		.replace(/>/g, "\\u003e")
		.replace(/&/g, "\\u0026")
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");
}

export function buildMarimoWorkerPrebootScript(jsUrl: string): string {
	return `<script>(function(){
window.__MARIMO_MOUNT_CONFIG__=window.__MARIMO_MOUNT_CONFIG__||{version:${escapeScriptJson(MARIMO_ISLANDS_VERSION)}};
var W=window.Worker;if(!W)return;
var jsUrl=${escapeScriptJson(jsUrl)};
var workerUrl=new URL("./assets/worker-cHYZNFD4.js",new URL(jsUrl,document.baseURI)).href;
var pre=null,buf=[],errEv=null,consumed=false;
try{
var wUrl=new URL(workerUrl);
var imp="import "+JSON.stringify(wUrl.href)+";";
var spawnUrl=wUrl.origin===window.location.origin
?wUrl.href
:window.location.origin==="null"
?"data:application/javascript,"+encodeURIComponent(imp)
:URL.createObjectURL(new Blob([imp],{type:"text/javascript"}));
pre=new W(spawnUrl,{name:${JSON.stringify(MARIMO_ISLANDS_VERSION)},type:"module"});
pre.addEventListener("message",function(ev){if(!consumed)buf.push(ev);});
pre.addEventListener("error",function(ev){if(!consumed)errEv=ev;});
}catch(e){pre=null;}
if(!pre)return;
window.__bkMarimoResetPreboot=function(){
if(pre&&!consumed){try{pre.terminate();}catch(e){}pre=null;buf=[];errEv=null;window.Worker=W;}
};
window.Worker=function(url,opts){
var u=String(url||"");
if(pre&&!consumed&&(u.indexOf("worker-cHYZNFD4.js")!==-1||((u.indexOf("blob:")===0||u.indexOf("data:")===0)&&opts&&opts.name===${JSON.stringify(MARIMO_ISLANDS_VERSION)}))){
consumed=true;
var w=pre;pre=null;
window.Worker=W;
var origAdd=w.addEventListener.bind(w);
w.addEventListener=function(type,fn,o){
var res=origAdd(type,fn,o);
if(type==="message"&&buf.length){
var items=buf.splice(0,buf.length);
queueMicrotask(function(){
for(var i=0;i<items.length;i++){
if(typeof fn==="function")fn.call(w,items[i]);
else if(fn&&fn.handleEvent)fn.handleEvent(items[i]);
}
});
}else if(type==="error"&&errEv){
var ev=errEv;errEv=null;
queueMicrotask(function(){
if(typeof fn==="function")fn.call(w,ev);
else if(fn&&fn.handleEvent)fn.handleEvent(ev);
});
}
return res;
};
return w;
}
return new W(url,opts);
};
window.Worker.prototype=W.prototype;
})();<\/script>`;
}
