# ---
# summary: Presents authoritative jackpot draws over the live server-connected board.
# ---
class_name JackpotPresenter
extends Node

signal presentation_finished()

const JackpotHexagonScript: GDScript = preload("res://game/scripts/jackpot_hexagon.gd")
const EvaMoneyScript: GDScript = preload("res://game/scripts/eva_money.gd")
const BoldFont: FontFile = preload("res://fonts/Montserrat/Montserrat-Bold.otf")
const ResultDisplaySeconds: float = 1.8

var canvas_layer: CanvasLayer
var view_model: Variant
var active_player_index: int = 0
var target_segment_index: int = 0
var instruction_label: Label
var result_label: Label
var presentation_generation: int = 0
var presenting: bool = false


func setup(required_canvas_layer: CanvasLayer, required_view_model: Variant) -> void:
    assert(required_canvas_layer != null)
    assert(required_view_model != null)
    canvas_layer = required_canvas_layer
    view_model = required_view_model


func present(event_dictionary: Dictionary) -> bool:
    assert(canvas_layer != null)
    assert(not presenting)
    assert(str(event_dictionary.get("type", "")) == "jackpot_drawn")
    if str(event_dictionary.get("player_id", "")) != str(view_model.local_player_id):
        return false
    active_player_index = int(event_dictionary.get("player_segment_index", -1))
    target_segment_index = int(event_dictionary.get("segment_index", -1))
    assert(active_player_index >= 0 and active_player_index < JackpotHexagon.PlayerColors.size())
    assert(target_segment_index >= 0 and target_segment_index < JackpotHexagon.PlayerColors.size())
    presenting = true
    presentation_generation += 1
    _build_overlay(EvaMoneyScript.required_micro(event_dictionary, "jackpot_balance_before_micro"))
    return true


func cancel_presentation() -> void:
    presentation_generation += 1
    if not presenting:
        return
    presenting = false
    _clear_overlay()
    presentation_finished.emit()


func _build_overlay(jackpot_balance_micro: int) -> void:
    var dimmer: ColorRect = ColorRect.new()
    dimmer.name = "JackpotDimmer"
    dimmer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    dimmer.color = Color(0.0, 0.0, 0.0, 0.58)
    dimmer.mouse_filter = Control.MOUSE_FILTER_STOP
    canvas_layer.add_child(dimmer)

    var center: CenterContainer = CenterContainer.new()
    center.name = "JackpotPresentation"
    center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    center.mouse_filter = Control.MOUSE_FILTER_STOP
    canvas_layer.add_child(center)

    var panel: PanelContainer = PanelContainer.new()
    panel.custom_minimum_size = Vector2(590.0, 470.0)
    var panel_style: StyleBoxFlat = StyleBoxFlat.new()
    panel_style.bg_color = Color(0.055, 0.05, 0.043, 0.97)
    panel_style.border_color = Color(0.72, 0.61, 0.38, 0.72)
    panel_style.set_border_width_all(2)
    panel_style.set_corner_radius_all(18)
    panel_style.shadow_color = Color(0.0, 0.0, 0.0, 0.5)
    panel_style.shadow_size = 16
    panel.add_theme_stylebox_override("panel", panel_style)
    center.add_child(panel)

    var margin: MarginContainer = MarginContainer.new()
    margin.add_theme_constant_override("margin_left", 34)
    margin.add_theme_constant_override("margin_top", 24)
    margin.add_theme_constant_override("margin_right", 34)
    margin.add_theme_constant_override("margin_bottom", 24)
    panel.add_child(margin)

    var content: VBoxContainer = VBoxContainer.new()
    content.alignment = BoxContainer.ALIGNMENT_CENTER
    content.add_theme_constant_override("separation", 5)
    margin.add_child(content)

    content.add_child(_label("CURRENT JACKPOT", 13, Color(0.72, 0.68, 0.59, 1.0)))
    content.add_child(_label(
        "%s EVA" % EvaMoneyScript.format_micro(jackpot_balance_micro),
        34,
        Color(0.98, 0.71, 0.20, 1.0)
    ))

    instruction_label = _label(
        "LAND ON YOUR COLOR TO WIN",
        15,
        JackpotHexagon.PlayerColors[active_player_index].lightened(0.18)
    )
    content.add_child(instruction_label)

    var hexagon: JackpotHexagon = JackpotHexagonScript.new()
    hexagon.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
    hexagon.configure(active_player_index, -1, true, target_segment_index)
    hexagon.draw_finished.connect(_on_draw_finished)
    content.add_child(hexagon)

    result_label = _label("DRAWING...", 19, JackpotHexagon.PlayerColors[active_player_index].lightened(0.18))
    result_label.custom_minimum_size.y = 28.0
    content.add_child(result_label)


func _on_draw_finished(selected_segment_index: int) -> void:
    assert(presenting)
    assert(selected_segment_index == target_segment_index)
    var won: bool = selected_segment_index == active_player_index
    instruction_label.text = ""
    result_label.text = "JACKPOT WON" if won else "NO WIN · JACKPOT CARRIES OVER"
    result_label.add_theme_color_override(
        "font_color",
        Color(0.98, 0.71, 0.20, 1.0) if won else Color(0.78, 0.75, 0.68, 1.0)
    )
    var completion_generation: int = presentation_generation
    await get_tree().create_timer(ResultDisplaySeconds).timeout
    if completion_generation != presentation_generation:
        return
    presenting = false
    _clear_overlay()
    presentation_finished.emit()


func _clear_overlay() -> void:
    instruction_label = null
    result_label = null
    for child: Node in canvas_layer.get_children():
        if child.name == "JackpotDimmer" or child.name == "JackpotPresentation":
            child.queue_free()


func _label(label_text: String, font_size: int, font_color: Color) -> Label:
    var label: Label = Label.new()
    label.text = label_text
    label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    label.add_theme_font_override("font", BoldFont)
    label.add_theme_font_size_override("font_size", font_size)
    label.add_theme_color_override("font_color", font_color)
    return label
