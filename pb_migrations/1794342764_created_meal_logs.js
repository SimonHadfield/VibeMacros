/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = new Collection({
    "createRule": "@request.auth.id != \"\"",
    "deleteRule": "@request.auth.id = user",
    "fields": [
      {
        "autogeneratePattern": "[a-z0-9]{15}",
        "help": "",
        "hidden": false,
        "id": "text3208210256",
        "max": 15,
        "min": 15,
        "name": "id",
        "pattern": "^[a-z0-9]+$",
        "presentable": false,
        "primaryKey": true,
        "required": true,
        "system": true,
        "type": "text"
      },
      {
        "cascadeDelete": false,
        "collectionId": "_pb_users_auth_",
        "help": "",
        "hidden": false,
        "id": "relation2375276105",
        "maxSelect": 1,
        "minSelect": 0,
        "name": "user",
        "presentable": false,
        "required": true,
        "system": false,
        "type": "relation"
      },
      {
        "cascadeDelete": false,
        "collectionId": "pbc_538580139",
        "help": "",
        "hidden": false,
        "id": "relation2982008523",
        "maxSelect": 1,
        "minSelect": 0,
        "name": "phase",
        "presentable": false,
        "required": false,
        "system": false,
        "type": "relation"
      },
      {
        "cascadeDelete": false,
        "collectionId": "pbc_4006550583",
        "help": "",
        "hidden": false,
        "id": "relation2856095183",
        "maxSelect": 1,
        "minSelect": 0,
        "name": "food_item",
        "presentable": false,
        "required": false,
        "system": false,
        "type": "relation"
      },
      {
        "help": "",
        "hidden": false,
        "id": "date2862495610",
        "max": "",
        "min": "",
        "name": "date",
        "presentable": false,
        "required": true,
        "system": false,
        "type": "date"
      },
      {
        "help": "",
        "hidden": false,
        "id": "select3067147155",
        "maxSelect": 1,
        "name": "meal_slot",
        "presentable": false,
        "required": true,
        "system": false,
        "type": "select",
        "values": [
          "breakfast",
          "lunch",
          "dinner",
          "snack",
          "pre_workout",
          "post_workout"
        ]
      },
      {
        "help": "",
        "hidden": false,
        "id": "number1030124933",
        "max": null,
        "min": null,
        "name": "amount_g",
        "onlyInt": false,
        "presentable": false,
        "required": true,
        "system": false,
        "type": "number"
      },
      {
        "help": "",
        "hidden": false,
        "id": "number627390209",
        "max": null,
        "min": null,
        "name": "calories",
        "onlyInt": false,
        "presentable": false,
        "required": true,
        "system": false,
        "type": "number"
      },
      {
        "help": "",
        "hidden": false,
        "id": "number2933006771",
        "max": null,
        "min": null,
        "name": "protein_g",
        "onlyInt": false,
        "presentable": false,
        "required": true,
        "system": false,
        "type": "number"
      },
      {
        "help": "",
        "hidden": false,
        "id": "number1323678391",
        "max": null,
        "min": null,
        "name": "carbs_g",
        "onlyInt": false,
        "presentable": false,
        "required": false,
        "system": false,
        "type": "number"
      },
      {
        "help": "",
        "hidden": false,
        "id": "number4006056058",
        "max": null,
        "min": null,
        "name": "fat_g",
        "onlyInt": false,
        "presentable": false,
        "required": false,
        "system": false,
        "type": "number"
      },
      {
        "autogeneratePattern": "",
        "help": "",
        "hidden": false,
        "id": "text3436728188",
        "max": 0,
        "min": 0,
        "name": "quick_add_name",
        "pattern": "",
        "presentable": false,
        "primaryKey": false,
        "required": false,
        "system": false,
        "type": "text"
      },
      {
        "help": "",
        "hidden": false,
        "id": "bool1604369671",
        "name": "is_training_day",
        "presentable": false,
        "required": false,
        "system": false,
        "type": "bool"
      },
      {
        "autogeneratePattern": "",
        "help": "",
        "hidden": false,
        "id": "text18589324",
        "max": 0,
        "min": 0,
        "name": "notes",
        "pattern": "",
        "presentable": false,
        "primaryKey": false,
        "required": false,
        "system": false,
        "type": "text"
      }
    ],
    "id": "pbc_2390422320",
    "indexes": [],
    "listRule": "@request.auth.id = user || (@request.auth.id != \"\" && user.show_in_partner_dashboard = true)",
    "name": "meal_logs",
    "system": false,
    "type": "base",
    "updateRule": "@request.auth.id = user",
    "viewRule": "@request.auth.id = user || (@request.auth.id != \"\" && user.show_in_partner_dashboard = true)"
  });

  return app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("pbc_2390422320");

  return app.delete(collection);
})
