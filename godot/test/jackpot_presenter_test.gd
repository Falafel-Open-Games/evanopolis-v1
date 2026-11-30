extends SceneTree

const JackpotPresenterScript: GDScript = preload("res://game/scripts/jackpot_presenter.gd")

var failures: int = 0


class ViewModelStub:
    extends RefCounted

    var local_player_id: String = "player_1"


func _init() -> void:
    call_deferred("_run")


func _run() -> void:
    var host: Node = Node.new()
    root.add_child(host)
    var canvas_layer: CanvasLayer = CanvasLayer.new()
    host.add_child(canvas_layer)
    var presenter: JackpotPresenter = JackpotPresenterScript.new()
    host.add_child(presenter)
    var view_model: ViewModelStub = ViewModelStub.new()
    presenter.setup(canvas_layer, view_model)
    var completions: Array[int] = []
    presenter.presentation_finished.connect(func() -> void: completions.append(1))

    var presented: bool = presenter.present({
        "type": "jackpot_drawn",
        "player_id": "player_1",
        "player_segment_index": 0,
        "segment_index": 4,
        "won": false,
        "jackpot_balance_before_micro": 253_040,
        "amount_micro": 0,
    })
    await process_frame

    _assert_true(presented, "active player receives the roulette presentation")
    _assert_true(presenter.presenting, "authoritative jackpot event starts presentation")
    _assert_true(canvas_layer.has_node("JackpotDimmer"), "presentation dims the board")
    _assert_true(canvas_layer.has_node("JackpotPresentation"), "presentation shows the approved jackpot panel")
    _assert_true(
        _contains_label_text(canvas_layer, "0.25304 EVA"),
        "presentation formats the authoritative jackpot balance"
    )

    presenter.cancel_presentation()
    await process_frame
    await process_frame
    _assert_true(not presenter.presenting, "resync cancellation stops the presentation")
    _assert_equal(completions.size(), 1, "resync cancellation releases the event queue")
    _assert_true(not canvas_layer.has_node("JackpotDimmer"), "resync cancellation removes the dimmer")
    _assert_true(not canvas_layer.has_node("JackpotPresentation"), "resync cancellation removes the panel")

    view_model.local_player_id = "player_2"
    var non_active_presented: bool = presenter.present({
        "type": "jackpot_drawn",
        "player_id": "player_1",
        "player_segment_index": 0,
        "segment_index": 0,
        "won": true,
        "jackpot_balance_before_micro": 253_040,
        "amount_micro": 253_040,
    })
    _assert_true(not non_active_presented, "non-active player does not receive the roulette presentation")
    _assert_true(not presenter.presenting, "non-active result does not occupy the presentation queue")

    host.queue_free()
    await process_frame
    if failures > 0:
        quit(1)
        return
    print("Jackpot presenter tests passed")
    quit()


func _contains_label_text(parent: Node, expected_text: String) -> bool:
    for child: Node in parent.get_children():
        if child is Label and (child as Label).text == expected_text:
            return true
        if _contains_label_text(child, expected_text):
            return true
    return false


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
