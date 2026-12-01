extends SceneTree

const FinalResultsPresenterScript: GDScript = preload("res://game/scripts/final_results_presenter.gd")

var failures: int = 0


class ViewModelStub:
    extends RefCounted

    var local_player_id: String = "player_4"
    var snapshot: Dictionary = {}

    func get_player_index(player_id: String) -> int:
        return int(player_id.trim_prefix("player_")) - 1


func _init() -> void:
    call_deferred("_run")


func _run() -> void:
    var host: Node = Node.new()
    root.add_child(host)
    var canvas_layer: CanvasLayer = CanvasLayer.new()
    host.add_child(canvas_layer)
    var presenter: FinalResultsPresenter = FinalResultsPresenterScript.new()
    host.add_child(presenter)
    var view_model: ViewModelStub = ViewModelStub.new()
    presenter.setup(canvas_layer, view_model, "pt_br")

    presenter.refresh()
    _assert_true(not presenter.is_visible(), "active snapshots do not show final results")

    view_model.snapshot = {"final_settlement": _six_player_settlement()}
    presenter.refresh()
    await process_frame

    _assert_true(presenter.is_visible(), "settled snapshot shows final results")
    _assert_true(canvas_layer.has_node("FinalResultsPresentation"), "results use one terminal overlay")
    _assert_true(_contains_label_text(canvas_layer, "OBRIGADO POR JOGAR"), "results use configured language")
    _assert_true(_contains_label_fragment(canvas_layer, "1.001 EVA"), "results show captured prize fund")
    _assert_true(_contains_label_text(canvas_layer, "#4  JOGADOR 6"), "results include zero-award fourth place")
    _assert_true(_contains_label_text(canvas_layer, "#6  JOGADOR 4  ·  VOCÊ"), "results identify the local row")
    _assert_true(_contains_label_text(canvas_layer, "ID da partida: six-player"), "results expose the authoritative match id")
    _assert_equal(_count_named_standings(canvas_layer), 6, "results render all six standings")

    var first_root: Control = presenter.presentation_root
    presenter.refresh()
    _assert_true(presenter.presentation_root == first_root, "same reconnect snapshot does not rebuild results")

    view_model.snapshot = {"final_settlement": null}
    presenter.refresh()
    await process_frame
    _assert_true(not presenter.is_visible(), "non-final snapshot clears results")

    host.queue_free()
    await process_frame
    if failures > 0:
        quit(1)
        return
    print("Final results presenter tests passed")
    quit()


func _six_player_settlement() -> Dictionary:
    return {
        "match_id": "six-player",
        "reason": "last_player_standing",
        "player_count": 6,
        "total_final_prize_fund_micro": 1_001_000,
        "standings": [
            _standing(1, "player_2", 25_000, 501_000),
            _standing(2, "player_5", 0, 300_000),
            _standing(3, "player_3", 0, 200_000),
            _standing(4, "player_6", 0, 0),
            _standing(5, "player_1", 0, 0),
            _standing(6, "player_4", 0, 0),
        ],
    }


func _standing(rank: int, player_id: String, balance_micro: int, award_micro: int) -> Dictionary:
    return {
        "rank": rank,
        "player_id": player_id,
        "gameplay_balance_micro": balance_micro,
        "prize_award_micro": award_micro,
        "total_due_micro": balance_micro + award_micro,
    }


func _contains_label_text(parent: Node, expected_text: String) -> bool:
    for child: Node in parent.get_children():
        if child is Label and (child as Label).text == expected_text:
            return true
        if _contains_label_text(child, expected_text):
            return true
    return false


func _contains_label_fragment(parent: Node, expected_text: String) -> bool:
    for child: Node in parent.get_children():
        if child is Label and (child as Label).text.contains(expected_text):
            return true
        if _contains_label_fragment(child, expected_text):
            return true
    return false


func _count_named_standings(parent: Node) -> int:
    var count: int = 0
    for child: Node in parent.get_children():
        if child.name.begins_with("Standing"):
            count += 1
        count += _count_named_standings(child)
    return count


func _assert_equal(actual: Variant, expected: Variant, label: String) -> void:
    if actual == expected:
        return
    failures += 1
    push_error("%s: expected %s, got %s" % [label, str(expected), str(actual)])


func _assert_true(value: bool, label: String) -> void:
    if value:
        return
    failures += 1
    push_error("%s: expected true" % label)
