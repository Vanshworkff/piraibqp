"""Terminal UI (Textual). Placeholder shell: browse bank -> pick questions -> build."""
from textual.app import App, ComposeResult
from textual.widgets import DataTable, Footer, Header


class QPBank(App):
    TITLE = "qpbank"
    BINDINGS = [("q", "quit", "Quit"), ("b", "build", "Build paper")]

    def compose(self) -> ComposeResult:
        yield Header()
        yield DataTable(id="bank")
        yield Footer()

    def on_mount(self) -> None:
        t = self.query_one(DataTable)
        t.add_columns("Paper", "Q", "Topic", "Marks")

    def action_build(self) -> None:
        self.notify("Build: not wired yet")


def run() -> None:
    QPBank().run()
