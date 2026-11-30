# ---
# summary: Provides URL-selectable jackpot presentation states for visual UX review.
# ---
extends Node

const JackpotHexagonScene: Script = preload("res://game/scripts/jackpot_hexagon.gd")
const BoldFont: FontFile = preload("res://fonts/Montserrat/Montserrat-Bold.otf")

var review_state: String = "intro"
var active_player_index: int = 0
var selected_segment_index: int = -1
var jackpot_text: String = "0.25304 EVA"
var spin_outcome: String = "miss"
var instruction_label: Label
var result_label: Label


func _ready() -> void:
    _read_review_configuration()
    _build_overlay()


func _read_review_configuration() -> void:
    if not OS.has_feature("web"):
        return
    var configuration_json: Variant = JavaScriptBridge.eval(
        "JSON.stringify(Object.fromEntries(new URLSearchParams(window.location.search)))",
        true
    )
    assert(configuration_json is String)
    var parsed: Variant = JSON.parse_string(configuration_json as String)
    assert(parsed is Dictionary)
    var configuration: Dictionary = parsed as Dictionary
    review_state = str(configuration.get("jackpot_state", "intro"))
    active_player_index = clampi(int(configuration.get("player", "1")) - 1, 0, 5)
    jackpot_text = str(configuration.get("jackpot", "0.25304 EVA"))
    spin_outcome = str(configuration.get("outcome", "miss"))
    if review_state == "win":
        selected_segment_index = active_player_index
    elif review_state == "miss":
        selected_segment_index = (active_player_index + 1) % 6


func _build_overlay() -> void:
    var canvas_layer: CanvasLayer = CanvasLayer.new()
    canvas_layer.layer = 20
    add_child(canvas_layer)

    var dimmer: ColorRect = ColorRect.new()
    dimmer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    dimmer.color = Color(0.0, 0.0, 0.0, 0.58)
    dimmer.mouse_filter = Control.MOUSE_FILTER_IGNORE
    canvas_layer.add_child(dimmer)

    var center: CenterContainer = CenterContainer.new()
    center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    center.mouse_filter = Control.MOUSE_FILTER_IGNORE
    canvas_layer.add_child(center)

    var panel: PanelContainer = PanelContainer.new()
    panel.custom_minimum_size = Vector2(590.0, 470.0)
    panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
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
    content.add_child(_label(jackpot_text, 34, Color(0.98, 0.71, 0.20, 1.0)))

    var instruction_text: String = _instruction_text()
    if instruction_text != "":
        instruction_label = _label(instruction_text, 15, Color(0.93, 0.90, 0.82, 1.0))
        instruction_label.add_theme_color_override(
            "font_color",
            JackpotHexagonScene.PlayerColors[active_player_index].lightened(0.18)
        )
        content.add_child(instruction_label)

    var hexagon: JackpotHexagon = JackpotHexagon.new()
    hexagon.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
    var spin_target_index: int = (
        active_player_index
        if spin_outcome == "win"
        else (active_player_index + 1) % JackpotHexagon.PlayerColors.size()
    )
    hexagon.configure(active_player_index, selected_segment_index, review_state == "spin", spin_target_index)
    hexagon.draw_finished.connect(_on_draw_finished)
    content.add_child(hexagon)

    if review_state != "intro":
        result_label = _label(_result_text(), 19, _result_color())
        result_label.custom_minimum_size.y = 28.0
        content.add_child(result_label)


func _on_draw_finished(selected_player_index: int) -> void:
    assert(review_state == "spin")
    assert(result_label != null)
    var won: bool = selected_player_index == active_player_index
    if instruction_label != null:
        instruction_label.text = ""
    result_label.text = "JACKPOT WON" if won else "NO WIN · JACKPOT CARRIES OVER"
    result_label.add_theme_color_override(
        "font_color",
        Color(0.98, 0.71, 0.20, 1.0) if won else Color(0.78, 0.75, 0.68, 1.0)
    )


func _label(text: String, font_size: int, font_color: Color) -> Label:
    var label: Label = Label.new()
    label.text = text
    label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    label.add_theme_font_override("font", BoldFont)
    label.add_theme_font_size_override("font_size", font_size)
    label.add_theme_color_override("font_color", font_color)
    return label


func _instruction_text() -> String:
    if review_state == "win":
        return ""
    if review_state == "miss":
        return ""
    if review_state == "spin":
        return "LAND ON YOUR COLOR TO WIN"
    return "PLAYER %d · LAND ON YOUR COLOR TO WIN" % (active_player_index + 1)


func _result_text() -> String:
    if review_state == "win":
        return "JACKPOT WON"
    if review_state == "miss":
        return "NO WIN · JACKPOT CARRIES OVER"
    if review_state == "spin":
        return "DRAWING..."
    return ""


func _result_color() -> Color:
    if review_state == "win":
        return Color(0.98, 0.71, 0.20, 1.0)
    if review_state == "miss":
        return Color(0.78, 0.75, 0.68, 1.0)
    return JackpotHexagonScene.PlayerColors[active_player_index].lightened(0.18)

