/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("_pb_users_auth_")

  // update collection data
  unmarshal({
    "listRule": "id = @request.auth.id || show_in_partner_dashboard = true"
  }, collection)

  // add field
  collection.fields.addAt(10, new Field({
    "autogeneratePattern": "",
    "help": "",
    "hidden": false,
    "id": "text3578368839",
    "max": 0,
    "min": 0,
    "name": "display_name",
    "pattern": "",
    "presentable": false,
    "primaryKey": false,
    "required": true,
    "system": false,
    "type": "text"
  }))

  // add field
  collection.fields.addAt(11, new Field({
    "help": "",
    "hidden": false,
    "id": "select1559855407",
    "maxSelect": 1,
    "name": "accent_theme",
    "presentable": false,
    "required": true,
    "system": false,
    "type": "select",
    "values": [
      "electric_blue",
      "soft_violet",
      "coral",
      "infrared",
      "matrix",
      "coral_burn",
      "arctic",
      "gunmetal"
    ]
  }))

  // add field
  collection.fields.addAt(12, new Field({
    "help": "",
    "hidden": false,
    "id": "select4020398583",
    "maxSelect": 1,
    "name": "sex",
    "presentable": false,
    "required": true,
    "system": false,
    "type": "select",
    "values": [
      "male",
      "female"
    ]
  }))

  // add field
  collection.fields.addAt(13, new Field({
    "help": "",
    "hidden": false,
    "id": "number3310020690",
    "max": null,
    "min": null,
    "name": "height_cm",
    "onlyInt": false,
    "presentable": false,
    "required": false,
    "system": false,
    "type": "number"
  }))

  // add field
  collection.fields.addAt(14, new Field({
    "help": "",
    "hidden": false,
    "id": "date4047949298",
    "max": "",
    "min": "",
    "name": "dob",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "date"
  }))

  // add field
  collection.fields.addAt(15, new Field({
    "help": "",
    "hidden": false,
    "id": "select2530962061",
    "maxSelect": 1,
    "name": "protein_goal_method",
    "presentable": false,
    "required": true,
    "system": false,
    "type": "select",
    "values": [
      "g_per_kg",
      "g_per_lb",
      "fixed_grams"
    ]
  }))

  // add field
  collection.fields.addAt(16, new Field({
    "help": "",
    "hidden": false,
    "id": "number1215706374",
    "max": 5,
    "min": 0.5,
    "name": "protein_goal_value",
    "onlyInt": false,
    "presentable": false,
    "required": true,
    "system": false,
    "type": "number"
  }))

  // add field
  collection.fields.addAt(17, new Field({
    "help": "",
    "hidden": false,
    "id": "number3690834548",
    "max": 30,
    "min": 3,
    "name": "ema_span_default",
    "onlyInt": false,
    "presentable": false,
    "required": true,
    "system": false,
    "type": "number"
  }))

  // add field
  collection.fields.addAt(18, new Field({
    "help": "",
    "hidden": false,
    "id": "bool111770887",
    "name": "cycle_tracking_enabled",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "bool"
  }))

  // add field
  collection.fields.addAt(19, new Field({
    "help": "",
    "hidden": false,
    "id": "date2916454879",
    "max": "",
    "min": "",
    "name": "cycle_day1_date",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "date"
  }))

  // add field
  collection.fields.addAt(20, new Field({
    "help": "",
    "hidden": false,
    "id": "bool2101683698",
    "name": "show_in_partner_dashboard",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "bool"
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("_pb_users_auth_")

  // update collection data
  unmarshal({
    "listRule": "id = @request.auth.id"
  }, collection)

  // remove field
  collection.fields.removeById("text3578368839")

  // remove field
  collection.fields.removeById("select1559855407")

  // remove field
  collection.fields.removeById("select4020398583")

  // remove field
  collection.fields.removeById("number3310020690")

  // remove field
  collection.fields.removeById("date4047949298")

  // remove field
  collection.fields.removeById("select2530962061")

  // remove field
  collection.fields.removeById("number1215706374")

  // remove field
  collection.fields.removeById("number3690834548")

  // remove field
  collection.fields.removeById("bool111770887")

  // remove field
  collection.fields.removeById("date2916454879")

  // remove field
  collection.fields.removeById("bool2101683698")

  return app.save(collection)
})
